use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{Millis, ProjectId, ThreadId};

/// A git repository or plain folder the user added; tasks branch off it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: ProjectId,
    /// What the user calls it; the folder's name until renamed.
    pub name: String,
    /// The colour of its tile, kept from when it was added unless the user changed it.
    pub color: ProjectColor,
    /// One or two letters on its tile, chosen so no two projects show the same.
    pub letters: String,
    /// The repository's top folder, or the folder itself when it isn't in git.
    pub path: PathBuf,
    /// The branch new tasks start from. `None` for a plain folder outside git, whose threads
    /// work in the folder itself and leave a thread's branch fields empty.
    pub default_branch: Option<String>,
    pub added_at: Millis,
    pub trust: Trust,
    /// Its folder isn't there any more, so nothing can start in it until it's found again.
    pub missing: bool,
    /// "No project": threads started without one, each in a folder of its own under `path`.
    pub scratch: bool,
}

/// A project tile's colour, one of eight that read apart on graphite.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum ProjectColor {
    Sky,
    Amber,
    Violet,
    Lime,
    Rose,
    Teal,
    Sand,
    Pink,
}

impl ProjectColor {
    pub const ALL: [Self; 8] = [
        Self::Sky,
        Self::Amber,
        Self::Violet,
        Self::Lime,
        Self::Rose,
        Self::Teal,
        Self::Sand,
        Self::Pink,
    ];

    /// The name stored in the database and sent over the wire.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Sky => "sky",
            Self::Amber => "amber",
            Self::Violet => "violet",
            Self::Lime => "lime",
            Self::Rose => "rose",
            Self::Teal => "teal",
            Self::Sand => "sand",
            Self::Pink => "pink",
        }
    }

    #[must_use]
    pub fn from_name(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|color| color.as_str() == name)
    }
}

/// Changes how a project shows; its folder is never touched.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProject {
    pub project: ProjectId,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub color: Option<ProjectColor>,
    #[serde(default)]
    pub letters: Option<String>,
}

/// Points a project whose folder went missing at where it is now.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct LocateProject {
    pub project: ProjectId,
    pub path: PathBuf,
}

/// Makes an empty repository and adds it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CreateProject {
    /// The new folder's name.
    pub name: String,
    /// The folder it goes in.
    pub parent: PathBuf,
}

/// Clones a repository into a new folder and adds it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CloneProject {
    /// The client's name for this clone, which its progress and cancelling use.
    pub clone: String,
    /// An https or ssh URL, or `owner/name` on GitHub.
    pub source: String,
    /// The folder the clone goes in; a taken name gets `-2`, `-3` and so on.
    pub parent: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CloneRef {
    pub clone: String,
}

/// How far a clone has got.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CloneProgress {
    pub clone: String,
    /// What git is doing, such as `Receiving objects`.
    pub stage: String,
    pub percent: Option<u8>,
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

/// What a project configures that runs code: hooks, MCP servers, plugins, agents and the
/// commands in its `.ferro/project.toml`.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSetup {
    pub hooks: Vec<Hook>,
    pub mcp_servers: Vec<McpServer>,
    /// Plugins the project turns on, by name.
    pub plugins: Vec<String>,
    /// Its agents' files, whose instructions its threads would follow.
    #[serde(default)]
    pub agents: Vec<AgentFile>,
    /// The commands its `.ferro/project.toml` has Ferro run.
    #[serde(default)]
    pub commands: Vec<ProjectCommand>,
}

/// A command a project's `.ferro/project.toml` has Ferro run.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ProjectCommand {
    pub kind: CommandKind,
    /// The check's name; the kind's own name for the others.
    pub name: String,
    pub run: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum CommandKind {
    /// Runs in each new worktree before the agent starts.
    Setup,
    /// Starts the dev server.
    Dev,
    /// One of the checks the line runs.
    Check,
}

/// An agent's file in `.ferro/agents`.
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
            && self.commands.is_empty()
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
    /// When its newest commit was made.
    pub committed_at: Millis,
    /// Commits it has that the default branch lacks; `None` where git can't count them.
    pub ahead: Option<u32>,
    /// Commits the default branch has that it lacks.
    pub behind: Option<u32>,
    /// Commits its copy on the remote has that it lacks, as of the last fetch; `None` when
    /// there are none, or there's no copy there.
    pub behind_remote: Option<u32>,
    /// The open thread working on it.
    pub thread: Option<ThreadId>,
}

/// A project's branches, and when Ferro last heard from the remote.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Branches {
    pub branches: Vec<Branch>,
    /// `None` when the project has never fetched.
    pub fetched_at: Option<Millis>,
}

/// A folder the user's agent CLIs have worked in, offered as a project on first run.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSuggestion {
    /// The repository's top folder, worktrees folded into their repository, or a plain folder.
    pub path: PathBuf,
    pub name: String,
    /// A git repository rather than a plain folder, such as Documents.
    pub git: bool,
    /// Sessions in the last 90 days.
    pub sessions: u32,
    /// Sessions in the last 30 days.
    pub recent: u32,
    pub last_used: Millis,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SetTrust {
    pub project: ProjectId,
    /// Trusts what the project configures now; `false` takes trust back.
    pub trusted: bool,
}
