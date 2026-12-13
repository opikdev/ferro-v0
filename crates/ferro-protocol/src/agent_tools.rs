//! What an agent Ferro started may ask of its project's tasks, through `ferrod mcp`. Each call carries
//! the token its session was given, which names the thread asking; nothing else does.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{Priority, TaskStatus};

/// One task: the caller's own when `task` is empty, else the one with that handle.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct GetTask {
    pub token: String,
    /// A handle such as `FER-12`, or its number.
    #[serde(default)]
    pub task: Option<String>,
}

/// The project's tasks whose title or description has every word of `query`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct SearchTasks {
    pub token: String,
    #[serde(default)]
    pub query: String,
    /// Every status when empty.
    #[serde(default)]
    pub status: Vec<TaskStatus>,
}

/// Work the agent found but shouldn't do now. It lands in Triage for the user.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct FileTask {
    pub token: String,
    pub title: String,
    pub description: String,
    #[serde(default)]
    pub criteria: Vec<String>,
    #[serde(default)]
    pub priority: Priority,
    /// Whether it must wait for the caller's own task to be done.
    #[serde(default)]
    pub after_mine: bool,
    /// Files it even though open tasks look the same.
    #[serde(default)]
    pub create_anyway: bool,
    /// The same key twice in one run files once, so a retried call is safe.
    #[serde(default)]
    pub key: Option<String>,
}
