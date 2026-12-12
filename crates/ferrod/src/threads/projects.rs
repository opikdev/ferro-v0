//! Projects, and whether agents may run what a project configures.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use ferro_agents::Untrusted;
use ferro_protocol::{
    AgentCommand, Branch, Branches, CliStep, CloneProgress, CloneProject, GitIdentity, Millis,
    Notice, Project, ProjectColor, ProjectId, ProjectRef, ProjectSetup, ProjectSuggestion,
    Provider, ProviderInfo, Readiness, SetupStep, TaskId, TaskRef, ThreadState, UpdateProject,
    WorktreeFile,
};
use tokio_util::sync::CancellationToken;

use super::{BRANCH_PREFIX, ThreadError, Threads};
use crate::clis::INSTALL_COMMAND as INSTALL_CLI;
use crate::home::HOME_ENV;
use crate::store::StoredProject;
use crate::{clone, files, git, identity, readiness, setup, suggest};

/// More than this is a list to read, not a pick.
const MAX_SUGGESTIONS: usize = 12;
/// Longer names don't fit anywhere a project shows.
const MAX_PROJECT_NAME: usize = 60;
/// An `origin` on this host means `gh` can open the project's pull requests.
const GITHUB_HOST: &str = "github.com";
/// Where commits come from when no connected account has an email.
const LOCAL_EMAIL_HOST: &str = "localhost";

impl Threads {
    pub(crate) async fn add_project(&self, path: &Path) -> Result<Project, ThreadError> {
        let (root, default_branch) = match git::toplevel(path).await {
            Ok(root) => {
                let branch = git::default_branch(&root).await?;
                self.sign_commits(&root).await;
                (root, Some(branch))
            }
            // Outside git the folder itself is the project.
            Err(_) => (plain_folder(path).await?, None),
        };
        if let Some(project) = self.store.project_at(&root)? {
            // A removed project comes back, threads and all.
            self.store.set_project_removed(project.id, None)?;
            let project = described(project).await;
            self.notify(Notice::ProjectUpdated(project.clone()));
            return Ok(project);
        }
        let name = root.file_name().map_or_else(
            || root.display().to_string(),
            |name| name.to_string_lossy().into_owned(),
        );
        let (color, letters) = identity::choose(&name, &self.tiles()?);
        let project = StoredProject {
            id: ProjectId::new(),
            name,
            root_commit: if default_branch.is_some() {
                git::root_commit(&root).await
            } else {
                None
            },
            default_branch,
            path: root,
            added_at: Millis::now(),
            trusted_setup: None,
            color: Some(color),
            letters: Some(letters),
            scratch: false,
        };
        self.store.insert_project(&project)?;
        tracing::info!(project = %project.id, "added a project");
        let project = described(project).await;
        self.notify(Notice::ProjectUpdated(project.clone()));
        Ok(project)
    }

    /// The tiles projects already show.
    fn tiles(&self) -> Result<Vec<(ProjectColor, String)>, ThreadError> {
        Ok(self
            .store
            .projects()?
            .into_iter()
            .filter_map(|project| Some((project.color?, project.letters?)))
            .collect())
    }

    pub(crate) async fn projects(&self) -> Result<Vec<Project>, ThreadError> {
        let mut projects = Vec::new();
        for mut project in self.store.projects()? {
            if self.fill_in(&mut project).await? {
                self.store.update_project(&project)?;
            }
            projects.push(described(project).await);
        }
        Ok(projects)
    }

    /// Folders the user's agent CLIs worked in lately that aren't projects, most used first.
    pub(crate) async fn suggest_projects(&self) -> Result<Vec<ProjectSuggestion>, ThreadError> {
        let home = self.user_home.clone();
        let scanned = home.clone();
        let folders = tokio::task::spawn_blocking(move || {
            suggest::session_folders(&scanned, SystemTime::now())
        })
        .await
        .unwrap_or_default();
        let mut roots = HashMap::new();
        let mut repos = HashSet::new();
        for folder in folders.keys() {
            // A session in the home folder isn't work on whatever repository holds it.
            if suggest::unlikely(folder, &home)
                || !tokio::fs::metadata(folder)
                    .await
                    .is_ok_and(|meta| meta.is_dir())
            {
                continue;
            }
            let root = match git::main_root(folder).await {
                Some(repo) => {
                    repos.insert(repo.clone());
                    repo
                }
                None => folder.clone(),
            };
            roots.insert(folder.clone(), root);
        }
        let mut suggestions = Vec::new();
        for (path, used) in suggest::by_root(folders, |folder| roots.get(folder).cloned()) {
            if suggest::unlikely(&path, &home)
                || path.starts_with(&self.worktrees)
                || self.store.project_at(&path)?.is_some()
            {
                continue;
            }
            let Some(name) = path
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
            else {
                continue;
            };
            suggestions.push(ProjectSuggestion {
                name,
                git: repos.contains(&path),
                sessions: used.sessions,
                recent: used.recent,
                last_used: used.last.map_or(Millis(0), Millis::from),
                path,
            });
        }
        suggest::rank(&mut suggestions);
        suggestions.truncate(MAX_SUGGESTIONS);
        Ok(suggestions)
    }

    /// Gives a project added before tiles and first commits were kept its own; `true` if
    /// anything changed.
    async fn fill_in(&self, project: &mut StoredProject) -> Result<bool, ThreadError> {
        let mut changed = false;
        if project.color.is_none() || project.letters.is_none() {
            let (color, letters) = identity::choose(&project.name, &self.tiles()?);
            project.color = Some(color);
            project.letters = Some(letters);
            changed = true;
        }
        if project.root_commit.is_none()
            && project.default_branch.is_some()
            && let Some(root) = git::root_commit(&project.path).await
        {
            project.root_commit = Some(root);
            changed = true;
        }
        Ok(changed)
    }

    /// Renames a project or changes its tile. Only how it shows changes; its folder stays.
    pub(crate) async fn update_project(
        &self,
        UpdateProject {
            project: id,
            name,
            color,
            letters,
        }: UpdateProject,
    ) -> Result<Project, ThreadError> {
        let mut project = self.store.project(id)?.ok_or(ThreadError::NoProject(id))?;
        if let Some(name) = name {
            let name = name.trim();
            if name.is_empty() || name.chars().count() > MAX_PROJECT_NAME {
                return Err(ThreadError::BadProject("a name needs 1 to 60 characters"));
            }
            name.clone_into(&mut project.name);
        }
        if let Some(color) = color {
            project.color = Some(color);
        }
        if let Some(letters) = letters {
            project.letters = Some(
                identity::tidy_letters(&letters)
                    .ok_or(ThreadError::BadProject("a tile needs a letter or two"))?,
            );
        }
        self.store.update_project(&project)?;
        let project = described(project).await;
        self.notify(Notice::ProjectUpdated(project.clone()));
        Ok(project)
    }

    /// Takes a project out of Ferro. Its threads stop and are archived, its tasks are hidden,
    /// and its folder, branches and worktrees stay; adding the folder again brings all of it back.
    pub(crate) async fn remove_project(&self, id: ProjectId) -> Result<(), ThreadError> {
        self.store.project(id)?.ok_or(ThreadError::NoProject(id))?;
        let tasks: Vec<TaskId> = self
            .store
            .tasks()?
            .into_iter()
            .filter(|task| task.project == id)
            .map(|task| task.id)
            .collect();
        for thread in self.store.threads()? {
            if thread.project != id {
                continue;
            }
            self.cancel_line_work(thread.id);
            self.runs.lock().await.remove(&thread.id);
            self.terminals.close_thread(thread.id);
            if matches!(thread.state, ThreadState::Running | ThreadState::NeedsYou) {
                self.set_state(thread.id, ThreadState::Failed)?;
            }
            if let Some(archived) = self.store.set_archived(thread.id, Some(Millis::now()))? {
                self.notify(Notice::ThreadUpdated(Box::new(archived)));
            }
        }
        self.store.set_project_removed(id, Some(Millis::now()))?;
        for task in tasks {
            self.notify(Notice::TaskRemoved(TaskRef { task }));
        }
        self.notify(Notice::ProjectRemoved(ProjectRef { project: id }));
        tracing::info!(project = %id, "removed a project");
        Ok(())
    }

    /// Points a project at where its folder is now, once that's checked to be the same
    /// repository, and reconnects its threads' worktrees to it.
    pub(crate) async fn locate_project(
        &self,
        id: ProjectId,
        path: &Path,
    ) -> Result<Project, ThreadError> {
        let mut project = self.store.project(id)?.ok_or(ThreadError::NoProject(id))?;
        let root = if project.default_branch.is_some() {
            let root = git::toplevel(path)
                .await
                .map_err(|_| ThreadError::NotSameRepository)?;
            if let Some(expected) = &project.root_commit
                && git::root_commit(&root).await.as_ref() != Some(expected)
            {
                return Err(ThreadError::NotSameRepository);
            }
            root
        } else {
            plain_folder(path).await?
        };
        if let Some(other) = self.store.project_at(&root)?
            && other.id != id
        {
            return Err(ThreadError::AlreadyAProject(other.name));
        }
        project.path.clone_from(&root);
        if project.default_branch.is_some() {
            let worktrees: Vec<PathBuf> = self
                .store
                .threads()?
                .into_iter()
                .chain(self.store.archived_threads()?)
                .filter(|thread| thread.project == id && thread.worktree.path != root)
                .map(|thread| thread.worktree.path)
                .filter(|worktree| worktree.is_dir())
                .collect();
            if let Err(error) = git::repair_worktrees(&root, &worktrees).await {
                tracing::warn!(project = %id, %error, "couldn't reconnect worktrees after a move");
            }
        }
        self.store.update_project(&project)?;
        tracing::info!(project = %id, "found a project's folder");
        let project = described(project).await;
        self.notify(Notice::ProjectUpdated(project.clone()));
        Ok(project)
    }

    /// Starts git in a plain-folder project and commits what's in it, so threads get worktrees.
    pub(crate) async fn init_project(&self, id: ProjectId) -> Result<Project, ThreadError> {
        let mut project = self.store.project(id)?.ok_or(ThreadError::NoProject(id))?;
        if project.default_branch.is_some() {
            return Err(ThreadError::BadProject("it's already a git repository"));
        }
        let committer = self.committer_for(&project.path).await;
        git::init_with_commit(&project.path, &self.user_home, committer.as_ref()).await?;
        project.default_branch = Some(git::default_branch(&project.path).await?);
        project.root_commit = git::root_commit(&project.path).await;
        self.store.update_project(&project)?;
        tracing::info!(project = %id, "started git in a project");
        let project = described(project).await;
        self.notify(Notice::ProjectUpdated(project.clone()));
        Ok(project)
    }

    /// Makes `parent/name` with an empty repository, or as a plain folder without git, and adds it.
    pub(crate) async fn create_project(
        &self,
        name: &str,
        parent: &Path,
    ) -> Result<Project, ThreadError> {
        let name = name.trim();
        if name.is_empty() || name == "." || name == ".." || name.contains(['/', '\\']) {
            return Err(ThreadError::BadProject(
                "a folder name can't be empty or hold a slash",
            ));
        }
        let parent = plain_folder(&self.expand_home(parent)).await?;
        let folder = parent.join(name);
        if tokio::fs::symlink_metadata(&folder).await.is_ok() {
            return Err(ThreadError::FolderExists(name.to_owned()));
        }
        tokio::fs::create_dir(&folder).await?;
        // Without git it's a plain folder, which can start git later.
        if !git::installed() {
            return self.add_project(&folder).await;
        }
        let committer = self.committer_for(&folder).await;
        if let Err(error) =
            git::init_with_commit(&folder, &self.user_home, committer.as_ref()).await
        {
            // Only this call made the folder, so nothing of the user's goes with it.
            tokio::fs::remove_dir_all(&folder).await.ok();
            return Err(error.into());
        }
        self.add_project(&folder).await
    }

    /// Clones `source` into a free folder in `parent` and adds it, telling clients how far it
    /// has got as it goes.
    pub(crate) async fn clone_project(
        &self,
        CloneProject {
            clone: name,
            source,
            parent,
        }: CloneProject,
    ) -> Result<Project, ThreadError> {
        let source = clone::Source::parse(&source)?;
        let parent = self.expand_home(&parent);
        tokio::fs::create_dir_all(&parent).await?;
        let into = clone::free_folder(&parent, &source.name()).await?;
        let cancel = CancellationToken::new();
        self.clones
            .lock()
            .expect("lock poisoned")
            .insert(name.clone(), cancel.clone());
        let gh = readiness::find_gh(self.forge.gh.as_deref());
        let cloned = clone::clone(&source, &into, gh.as_deref(), &cancel, |step| {
            self.notify(Notice::CloneProgress(CloneProgress {
                clone: name.clone(),
                stage: step.stage,
                percent: step.percent,
            }));
        })
        .await;
        self.clones.lock().expect("lock poisoned").remove(&name);
        cloned?;
        tracing::info!(into = %into.display(), "cloned a repository");
        self.add_project(&into).await
    }

    /// `~/x` under the user's home, as a shell would read it; other paths as they are.
    fn expand_home(&self, path: &Path) -> PathBuf {
        match path.strip_prefix("~") {
            Ok(rest) => self.user_home.join(rest),
            Err(_) => path.to_path_buf(),
        }
    }

    pub(crate) fn cancel_clone(&self, name: &str) {
        if let Some(cancel) = self.clones.lock().expect("lock poisoned").get(name) {
            cancel.cancel();
        }
    }

    /// What's in the way of running threads, checked now: each agent, git, and `gh` for a
    /// project on GitHub or when no project is named.
    pub(crate) async fn check_setup(
        &self,
        project: Option<ProjectId>,
    ) -> Result<Readiness, ThreadError> {
        let home = &self.user_home;
        let mut providers = Vec::new();
        for provider in Provider::ALL {
            // Afresh, as the user may have installed, updated or removed a copy since.
            let program = self.providers.choose(provider).await?.ok();
            let compat = self.providers.compat();
            let managed = program
                .as_deref()
                .is_some_and(|program| self.providers.is_ours(program));
            let found = readiness::provider(provider, program.as_deref(), home, compat, managed);
            providers.push(found.await);
        }
        let wants_github = match project {
            Some(id) => {
                let project = self.store.project(id)?.ok_or(ThreadError::NoProject(id))?;
                git::origin(&project.path)
                    .await
                    .is_some_and(|origin| origin.contains(GITHUB_HOST))
            }
            None => true,
        };
        let github = if wants_github {
            let gh = readiness::find_gh(self.forge.gh.as_deref());
            Some(readiness::github(gh.as_deref(), home).await)
        } else {
            None
        };
        Ok(Readiness {
            providers,
            git: readiness::git().await,
            github,
        })
    }

    pub(crate) async fn committer(
        &self,
        id: ProjectId,
    ) -> Result<Option<GitIdentity>, ThreadError> {
        let project = self.store.project(id)?.ok_or(ThreadError::NoProject(id))?;
        Ok(git::committer(&project.path, &self.user_home).await)
    }

    pub(crate) async fn set_committer(
        &self,
        id: ProjectId,
        name: &str,
        email: &str,
    ) -> Result<GitIdentity, ThreadError> {
        let project = self.store.project(id)?.ok_or(ThreadError::NoProject(id))?;
        if project.default_branch.is_none() {
            return Err(ThreadError::BadProject("it isn't a git repository"));
        }
        let (name, email) = (name.trim(), email.trim());
        if name.is_empty() || !email.contains('@') {
            return Err(ThreadError::BadProject(
                "git needs a name and an email address",
            ));
        }
        let committer = GitIdentity {
            name: name.to_owned(),
            email: email.to_owned(),
        };
        git::set_committer(&project.path, &committer).await?;
        tracing::info!(project = %id, "set who the project's commits are made as");
        Ok(committer)
    }

    /// Gives the repository at `dir` a name and email to commit as when git has none for it,
    /// so nobody is stopped to type them. The user's global git settings stay as they are.
    pub(crate) async fn sign_commits(&self, dir: &Path) {
        let Some(committer) = self.committer_for(dir).await else {
            return;
        };
        match git::set_committer(dir, &committer).await {
            Ok(()) => tracing::info!(dir = %dir.display(), "gave a project a name to commit as"),
            Err(error) => tracing::warn!(%error, "couldn't give a project a name to commit as"),
        }
    }

    /// A name and email for commits in `dir` when git has none: the Mac account's name, and
    /// the email of an account the user connected.
    async fn committer_for(&self, dir: &Path) -> Option<GitIdentity> {
        let home = &self.user_home;
        if git::committer(dir, home).await.is_some() {
            return None;
        }
        Some(GitIdentity {
            name: readiness::mac_name(home).await,
            email: self.account_email().await,
        })
    }

    /// GitHub's private email when `gh` is signed in, else an agent account's email.
    async fn account_email(&self) -> String {
        let home = &self.user_home;
        if let Some(gh) = readiness::find_gh(self.forge.gh.as_deref())
            && let Some(email) = readiness::github_email(&gh, home).await
        {
            return email;
        }
        for provider in [Provider::Claude, Provider::Codex] {
            let Ok(Ok(program)) = self.providers.program(provider).await else {
                continue;
            };
            if let Some(email) = readiness::provider(
                provider,
                Some(&program),
                home,
                self.providers.compat(),
                false,
            )
            .await
            .account
            {
                return email;
            }
        }
        format!("{}@{LOCAL_EMAIL_HOST}", readiness::short_name(home))
    }

    /// What a setup step runs. Signing in and updating run on the copy Ferro uses, by its full
    /// path, rather than whichever is first on `PATH`; installing, and updating Ferro's own
    /// copy, run ferrod itself.
    pub(crate) async fn setup_command(&self, step: SetupStep) -> Result<String, ThreadError> {
        let Some((provider, action)) = step.cli() else {
            return Ok(step.command().to_owned());
        };
        // Named outright, so the copy lands where this daemon looks for it.
        let home = quoted(self.providers.home());
        let install = || -> Result<String, ThreadError> {
            let ferrod = std::env::current_exe()?;
            Ok(format!(
                "{HOME_ENV}={home} {} {INSTALL_CLI} {}",
                quoted(&ferrod),
                provider.as_str()
            ))
        };
        if action == CliStep::Install {
            return install();
        }
        let program = self.providers.program(provider).await??;
        match action {
            CliStep::Update if self.providers.is_ours(&program) => install(),
            CliStep::Update => Ok(format!("{} update", quoted(&program))),
            _ => Ok(format!("{} {}", quoted(&program), sign_in_args(provider))),
        }
    }

    /// Lists the agents again, after one was installed or signed in.
    pub(crate) async fn refresh_providers(&self) -> Vec<ProviderInfo> {
        self.providers.relist().await
    }

    pub(crate) async fn project_files(
        &self,
        id: ProjectId,
    ) -> Result<Vec<WorktreeFile>, ThreadError> {
        let project = self.store.project(id)?.ok_or(ThreadError::NoProject(id))?;
        Ok(if project.default_branch.is_some() {
            files::list(&project.path).await?
        } else {
            files::list_plain(&project.path).await?
        })
    }

    pub(crate) async fn project_commands(
        &self,
        id: ProjectId,
        provider: Provider,
    ) -> Result<Vec<AgentCommand>, ThreadError> {
        let project = self.store.project(id)?.ok_or(ThreadError::NoProject(id))?;
        let program = self.providers.program(provider).await??;
        self.providers
            .commands(provider, &program, &project.path)
            .await
            .map_err(|problem| ThreadError::NoCommands { provider, problem })
    }

    /// The branches a new thread can start from: the default first, then the rest as git lists
    /// them, each with the open thread working on it. Ferro's branches for threads that have
    /// closed aren't among them.
    pub(crate) async fn project_branches(&self, id: ProjectId) -> Result<Branches, ThreadError> {
        let project = self.store.project(id)?.ok_or(ThreadError::NoProject(id))?;
        let Some(default_branch) = &project.default_branch else {
            return Ok(Branches {
                branches: Vec::new(),
                fetched_at: None,
            });
        };
        let open: Vec<_> = self
            .store
            .threads()?
            .into_iter()
            .filter(|thread| {
                thread.project == id
                    && thread.archived_at.is_none()
                    && thread.worktree.path != project.path
            })
            .collect();
        let mut branches: Vec<Branch> = git::branches(&project.path, default_branch)
            .await?
            .into_iter()
            .filter_map(|mut branch| {
                let local = git::local_name(&branch.name);
                branch.thread = open
                    .iter()
                    .find(|thread| !branch.remote && thread.worktree.branch == local)
                    .map(|thread| thread.id);
                (branch.thread.is_some() || !local.starts_with(BRANCH_PREFIX)).then_some(branch)
            })
            .collect();
        if let Some(at) = branches
            .iter()
            .position(|branch| &branch.name == default_branch)
        {
            let default = branches.remove(at);
            branches.insert(0, default);
        }
        Ok(Branches {
            branches,
            fetched_at: git::fetched_at(&project.path).await,
        })
    }

    /// Fetches from the remote, then lists the branches again.
    pub(crate) async fn project_fetch(&self, id: ProjectId) -> Result<Branches, ThreadError> {
        let project = self.store.project(id)?.ok_or(ThreadError::NoProject(id))?;
        if project.default_branch.is_some() {
            git::fetch(&project.path).await?;
        }
        self.project_branches(id).await
    }

    pub(crate) async fn project_setup(&self, id: ProjectId) -> Result<ProjectSetup, ThreadError> {
        let project = self.store.project(id)?.ok_or(ThreadError::NoProject(id))?;
        Ok(setup::read(&project.path).await)
    }

    /// Trusts the project's setup as it is now, or takes trust back.
    pub(crate) async fn set_trust(
        &self,
        id: ProjectId,
        trusted: bool,
    ) -> Result<Project, ThreadError> {
        let mut project = self.store.project(id)?.ok_or(ThreadError::NoProject(id))?;
        let approved = if trusted {
            Some(setup::read(&project.path).await)
        } else {
            None
        };
        self.store.set_trusted_setup(id, approved.as_ref())?;
        tracing::info!(project = %id, trusted, "changed a project's trust");
        project.trusted_setup = approved;
        let project = described(project).await;
        self.notify(Notice::ProjectUpdated(project.clone()));
        Ok(project)
    }

    /// What an agent working in `dir` must not load. Read from `dir` itself, since an agent's
    /// worktree can change its own setup.
    pub(super) async fn untrusted(
        &self,
        id: ProjectId,
        dir: &Path,
    ) -> Result<Option<Untrusted>, ThreadError> {
        let project = self.store.project(id)?.ok_or(ThreadError::NoProject(id))?;
        Ok(setup::untrusted(
            setup::read(dir).await,
            project.trusted_setup.as_ref(),
        ))
    }
}

async fn plain_folder(path: &Path) -> Result<PathBuf, ThreadError> {
    let folder = tokio::fs::canonicalize(path)
        .await
        .map_err(|_| ThreadError::NotAFolder(path.to_owned()))?;
    if tokio::fs::metadata(&folder).await?.is_dir() {
        Ok(folder)
    } else {
        Err(ThreadError::NotAFolder(path.to_owned()))
    }
}

pub(super) async fn described(project: StoredProject) -> Project {
    let trust = setup::trust(
        &setup::read(&project.path).await,
        project.trusted_setup.as_ref(),
    );
    // "No project" makes its folder again when a thread starts in it.
    let missing = !project.scratch
        && !tokio::fs::metadata(&project.path)
            .await
            .is_ok_and(|meta| meta.is_dir());
    Project {
        id: project.id,
        letters: project
            .letters
            .unwrap_or_else(|| identity::choose(&project.name, &[]).1),
        color: project.color.unwrap_or(ProjectColor::Sky),
        name: project.name,
        path: project.path,
        default_branch: project.default_branch,
        added_at: project.added_at,
        trust,
        missing,
        scratch: project.scratch,
    }
}

/// A path as one word for the login shell.
fn quoted(path: &Path) -> String {
    format!("'{}'", path.to_string_lossy().replace('\'', r"'\''"))
}

/// What signs a CLI in, after its program. Antigravity prints Google's page, then reads back
/// the code that page shows.
fn sign_in_args(provider: Provider) -> &'static str {
    match provider {
        Provider::Claude => "auth login",
        Provider::Codex => "login",
        Provider::Antigravity => "acp --login",
    }
}
