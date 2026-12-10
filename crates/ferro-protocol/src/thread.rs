use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{Effort, Line, Millis, ProjectId, Runtime, ThreadId, ThreadKind};

/// Work with an agent in a checkout of its own: a task that ends in a change, or a goal the
/// Planner splits into tasks.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Thread {
    pub id: ThreadId,
    pub project: ProjectId,
    pub title: String,
    pub kind: ThreadKind,
    /// The goal whose task this thread works on.
    pub goal: Option<ThreadId>,
    pub runtime: Runtime,
    /// The agent's default when `None`.
    pub model: Option<String>,
    pub effort: Option<Effort>,
    pub state: ThreadState,
    pub worktree: Worktree,
    /// Where its change is on the way to merged; `None` for a thread with no workflow.
    pub line: Option<Line>,
    pub created_at: Millis,
    pub updated_at: Millis,
    /// Put away by the user: left out of `thread.list`, and it can't run until restored.
    pub archived_at: Option<Millis>,
    /// Listed first in its group of the sidebar.
    pub pinned_at: Option<Millis>,
}

/// What the thread is doing, which decides where the sidebar lists it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum ThreadState {
    /// Waiting for the user's next message.
    Idle,
    Running,
    /// The agent can't go on until the user answers it.
    NeedsYou,
    /// The last turn failed or the agent stopped.
    Failed,
}

/// A git worktree on a branch of its own, made for one thread.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Worktree {
    pub path: PathBuf,
    pub branch: String,
    /// The commit it started from, which its changes are measured against.
    pub base: String,
}
