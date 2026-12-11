//! Projects, and whether agents may run what a project configures.

use std::path::{Path, PathBuf};

use ferro_agents::Untrusted;
use ferro_protocol::{
    AgentCommand, Branch, Millis, Notice, Project, ProjectId, ProjectSetup, Runtime, WorktreeFile,
};

use super::{BRANCH_PREFIX, ThreadError, Threads};
use crate::files;
use crate::git;
use crate::setup;
use crate::store::StoredProject;

impl Threads {
    pub(crate) async fn add_project(&self, path: &Path) -> Result<Project, ThreadError> {
        let (root, default_branch) = match git::toplevel(path).await {
            Ok(root) => {
                let branch = git::default_branch(&root).await?;
                (root, Some(branch))
            }
            // Outside git the folder itself is the project.
            Err(_) => (plain_folder(path).await?, None),
        };
        if let Some(project) = self.store.project_at(&root)? {
            return Ok(described(project).await);
        }
        let project = StoredProject {
            id: ProjectId::new(),
            name: root.file_name().map_or_else(
                || root.display().to_string(),
                |name| name.to_string_lossy().into_owned(),
            ),
            default_branch,
            path: root,
            added_at: Millis::now(),
            trusted_setup: None,
        };
        self.store.insert_project(&project)?;
        tracing::info!(project = %project.id, "added a project");
        let project = described(project).await;
        self.notify(Notice::ProjectUpdated(project.clone()));
        Ok(project)
    }

    pub(crate) async fn projects(&self) -> Result<Vec<Project>, ThreadError> {
        let mut projects = Vec::new();
        for project in self.store.projects()? {
            projects.push(described(project).await);
        }
        Ok(projects)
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
        runtime: Runtime,
    ) -> Result<Vec<AgentCommand>, ThreadError> {
        let project = self.store.project(id)?.ok_or(ThreadError::NoProject(id))?;
        let program = self.agents.program(runtime).await??;
        self.agents
            .commands(runtime, &program, &project.path)
            .await
            .map_err(|problem| ThreadError::NoCommands { runtime, problem })
    }

    /// The branches a new thread can start from: the default first, then the rest as git lists
    /// them. Threads' own branches aren't among them.
    pub(crate) async fn project_branches(&self, id: ProjectId) -> Result<Vec<Branch>, ThreadError> {
        let project = self.store.project(id)?.ok_or(ThreadError::NoProject(id))?;
        let Some(default_branch) = &project.default_branch else {
            return Ok(Vec::new());
        };
        let mut branches: Vec<Branch> = git::branches(&project.path)
            .await?
            .into_iter()
            .filter(|branch| !git::local_name(&branch.name).starts_with(BRANCH_PREFIX))
            .collect();
        if let Some(at) = branches
            .iter()
            .position(|branch| &branch.name == default_branch)
        {
            let default = branches.remove(at);
            branches.insert(0, default);
        }
        Ok(branches)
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

async fn described(project: StoredProject) -> Project {
    let trust = setup::trust(
        &setup::read(&project.path).await,
        project.trusted_setup.as_ref(),
    );
    Project {
        id: project.id,
        name: project.name,
        path: project.path,
        default_branch: project.default_branch,
        added_at: project.added_at,
        trust,
    }
}
