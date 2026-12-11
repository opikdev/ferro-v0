//! Projects, and whether agents may run what a project configures.

use std::path::Path;

use ferro_agents::Untrusted;
use ferro_protocol::{Branch, Millis, Notice, Project, ProjectId, ProjectSetup};

use super::{BRANCH_PREFIX, ThreadError, Threads};
use crate::git;
use crate::setup;
use crate::store::StoredProject;

impl Threads {
    pub(crate) async fn add_project(&self, path: &Path) -> Result<Project, ThreadError> {
        let root = git::toplevel(path).await?;
        if let Some(project) = self.store.project_at(&root)? {
            return Ok(described(project).await);
        }
        let project = StoredProject {
            id: ProjectId::new(),
            name: root.file_name().map_or_else(
                || root.display().to_string(),
                |name| name.to_string_lossy().into_owned(),
            ),
            default_branch: git::default_branch(&root).await?,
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

    /// The branches a new thread can start from: the default first, then the rest as git lists
    /// them. Threads' own branches aren't among them.
    pub(crate) async fn project_branches(&self, id: ProjectId) -> Result<Vec<Branch>, ThreadError> {
        let project = self.store.project(id)?.ok_or(ThreadError::NoProject(id))?;
        let mut branches: Vec<Branch> = git::branches(&project.path)
            .await?
            .into_iter()
            .filter(|branch| !git::local_name(&branch.name).starts_with(BRANCH_PREFIX))
            .collect();
        if let Some(at) = branches
            .iter()
            .position(|branch| branch.name == project.default_branch)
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
