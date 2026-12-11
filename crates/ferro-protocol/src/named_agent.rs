//! Agents the user names and sets up once, such as a copywriter: instructions and what runs
//! them, kept as Markdown files, personal or in a project's `.ferro/agents`.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{Effort, ProjectId, Runtime};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum AgentScope {
    /// In `~/.ferro/agents`, for every project.
    Personal,
    /// In a project's `.ferro/agents`, shared through its repository.
    Project,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct NamedAgent {
    pub name: String,
    /// One line on when to use it, which menus show and the Planner reads.
    pub description: String,
    /// Added to what the agent is told before every session, never in place of it.
    pub instructions: String,
    /// What runs it; each `None` means the user's default.
    pub runtime: Option<Runtime>,
    pub model: Option<String>,
    pub effort: Option<Effort>,
    /// Its tile's colour, by name, such as `amber`.
    pub color: Option<String>,
    pub scope: AgentScope,
    /// The project a project agent belongs to.
    pub project: Option<ProjectId>,
    /// False for a project's agent until the user trusts the project's setup as it is.
    pub usable: bool,
}

/// A named agent by where it lives and its name.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AgentRef {
    pub scope: AgentScope,
    pub project: Option<ProjectId>,
    pub name: String,
}

/// Creates a named agent, or changes the one called `previous` in the same place.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SaveNamedAgent {
    pub previous: Option<String>,
    pub name: String,
    pub description: String,
    pub instructions: String,
    pub runtime: Option<Runtime>,
    pub model: Option<String>,
    pub effort: Option<Effort>,
    pub color: Option<String>,
    pub scope: AgentScope,
    pub project: Option<ProjectId>,
}
