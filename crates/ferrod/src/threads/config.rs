//! A project's `.ferro/project.toml`, as Settings shows and edits it.

use std::path::PathBuf;

use ferro_protocol::{
    CheckCommand, ProjectConfig, ProjectConfigView, ProjectId, SetupReview, Trust,
};

use super::{ThreadError, Threads};
use crate::project_config::{self, OwnCommands, PROJECT_FILE};
use crate::stations::checks;
use crate::store::StoredProject;
use crate::terminals::dev_script;
use crate::{git, setup};

impl Threads {
    /// The project's own folder, where its config is read from.
    pub(super) fn folder(&self, id: ProjectId) -> Result<PathBuf, ThreadError> {
        Ok(self
            .store
            .project(id)?
            .ok_or(ThreadError::NoProject(id))?
            .path)
    }

    pub(crate) async fn project_config(
        &self,
        id: ProjectId,
    ) -> Result<ProjectConfigView, ThreadError> {
        let root = self.folder(id)?;
        let (config, error) = match project_config::read(&root) {
            Ok(config) => (config, None),
            Err(error) => (ProjectConfig::default(), Some(error.to_string())),
        };
        let uncommitted = git::is_dirty_path(&root, PROJECT_FILE)
            .await
            .unwrap_or(false);
        Ok(ProjectConfigView {
            config,
            detected_dev: dev_script::suggested(&root),
            detected_checks: checks::suggested(&root)
                .into_iter()
                .map(CheckCommand::from)
                .collect(),
            uncommitted,
            error,
        })
    }

    pub(crate) async fn set_project_config(
        &self,
        id: ProjectId,
        config: ProjectConfig,
    ) -> Result<ProjectConfigView, ThreadError> {
        let project = self.store.project(id)?.ok_or(ThreadError::NoProject(id))?;
        let config = project_config::tidy(config)?;
        // The user's own edit leaves a project trusted that was, or had nothing to trust, as
        // for named agents.
        let trusted = own_commands(&project).await == OwnCommands::Run;
        project_config::write(&project.path, &config)?;
        tracing::info!(project = %id, "changed the project's config");
        if trusted {
            self.set_trust(id, true).await?;
        }
        self.project_config(id).await
    }

    /// Whether Ferro may run the commands the project's file names.
    pub(super) async fn own_commands(&self, id: ProjectId) -> Result<OwnCommands, ThreadError> {
        let project = self.store.project(id)?.ok_or(ThreadError::NoProject(id))?;
        Ok(own_commands(&project).await)
    }

    pub(crate) async fn review_setup(&self, id: ProjectId) -> Result<SetupReview, ThreadError> {
        let project = self.store.project(id)?.ok_or(ThreadError::NoProject(id))?;
        Ok(SetupReview {
            current: setup::read(&project.path).await,
            trusted: project.trusted_setup,
        })
    }
}

/// The commands run once the user trusts the project's setup as it is now, or when it has
/// nothing to trust.
async fn own_commands(project: &StoredProject) -> OwnCommands {
    match setup::trust(
        &setup::read(&project.path).await,
        project.trusted_setup.as_ref(),
    ) {
        Trust::Review => OwnCommands::Skip,
        Trust::Trusted | Trust::NotNeeded => OwnCommands::Run,
    }
}
