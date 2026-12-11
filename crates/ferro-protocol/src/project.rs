use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{Millis, ProjectId};

/// A git repository the user added; tasks branch off it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: ProjectId,
    /// The repository folder's name.
    pub name: String,
    /// The repository's top folder, or the folder itself when it isn't in git.
    pub path: PathBuf,
    /// The branch new tasks start from. `None` for a plain folder outside git, whose threads
    /// work in the folder itself and leave a thread's branch fields empty.
    pub default_branch: Option<String>,
    pub added_at: Millis,
    pub trust: Trust,
}

/// Whether agents in a project may run what the project itself configures.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum Trust {
    /// The project configures nothing that runs.
    NotNeeded,
    /// The user approved what it configures, as it is now.
    Trusted,
    /// It configures something the user hasn't approved, or that changed since; agents run
    /// without it.
    Review,
}

/// What a project configures for agents that runs code: hooks, MCP servers and plugins.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSetup {
    pub hooks: Vec<Hook>,
    pub mcp_servers: Vec<McpServer>,
    /// Plugins the project turns on, by name.
    pub plugins: Vec<String>,
    /// Its named agents' files, whose instructions its agents would follow.
    #[serde(default)]
    pub agents: Vec<AgentFile>,
}

/// A named agent's file in `.ferro/agents`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AgentFile {
    /// Its path from the project's folder.
    pub path: String,
    pub text: String,
}

impl ProjectSetup {
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.hooks.is_empty()
            && self.mcp_servers.is_empty()
            && self.plugins.is_empty()
            && self.agents.is_empty()
    }
}

/// A command Claude Code runs on an event, from `.claude/settings.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Hook {
    /// When it runs, such as `PreToolUse`.
    pub event: String,
    pub command: String,
}

/// A server from `.mcp.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct McpServer {
    pub name: String,
    /// The command it starts, or the address it connects to.
    pub command: String,
}

/// A branch a new thread can start from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Branch {
    /// As git names it: `main`, or `origin/main` for a branch only the remote has.
    pub name: String,
    /// Only the remote has it, so a worktree from it starts from the remote's copy.
    pub remote: bool,
    /// The project's checkout is on it.
    pub current: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SetTrust {
    pub project: ProjectId,
    /// Trusts what the project configures now; `false` takes trust back.
    pub trusted: bool,
}
