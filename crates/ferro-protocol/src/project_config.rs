use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{ProjectId, ProjectSetup};

/// Fix rounds a project gets when its file doesn't say.
pub const DEFAULT_FIX_ROUNDS: u8 = 2;
/// The most fix rounds a project may ask for.
pub const MAX_FIX_ROUNDS: u8 = 5;

/// What `.ferro/project.toml` says about how the project's worktrees work.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ProjectConfig {
    /// Runs in each new worktree before its agent starts.
    pub setup: Option<String>,
    /// Files git ignores that each new worktree gets a copy of, from the project's folder.
    pub copy: Vec<String>,
    /// Starts the dev server.
    pub dev: Option<String>,
    /// The checks that decide a change works; `None` when the file names none, and Ferro uses
    /// what the project's build files suggest.
    pub checks: Option<Vec<CheckCommand>>,
    /// How many times failed checks, a review or CI go back to the agent.
    pub fix_rounds: u8,
}

impl Default for ProjectConfig {
    fn default() -> Self {
        Self {
            setup: None,
            copy: Vec::new(),
            dev: None,
            checks: None,
            fix_rounds: DEFAULT_FIX_ROUNDS,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CheckCommand {
    pub name: String,
    pub run: String,
}

/// A project's config, with what Ferro would use where it says nothing.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ProjectConfigView {
    pub config: ProjectConfig,
    /// The dev server command the project's build files suggest.
    pub detected_dev: Option<String>,
    /// The checks the project's build files suggest.
    pub detected_checks: Vec<CheckCommand>,
    /// Whether the file has changes git hasn't committed, so the team doesn't have them.
    pub uncommitted: bool,
    /// Why the file couldn't be read, when it couldn't; the config is then the defaults.
    pub error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SetProjectConfig {
    pub project: ProjectId,
    pub config: ProjectConfig,
}

/// What a project runs now, and what the user last trusted, to show what changed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SetupReview {
    pub current: ProjectSetup,
    /// `None` when the user never trusted this project's setup.
    pub trusted: Option<ProjectSetup>,
}
