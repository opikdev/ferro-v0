use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{
    Answer, AttachmentId, Effort, ProjectId, Provider, SendMode, ThreadId, ThreadKind, TurnId,
    WorkIn, Workflow,
};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AddProject {
    /// Any folder inside the repository.
    pub path: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CreateThread {
    /// `None` starts it with no project, in a new folder of its own.
    pub project: Option<ProjectId>,
    /// The first message, which also names the thread.
    pub prompt: String,
    pub provider: Provider,
    pub model: Option<String>,
    pub effort: Option<Effort>,
    /// How far Ferro takes the change on its own; `None` leaves it to the user.
    pub workflow: Option<Workflow>,
    pub kind: ThreadKind,
    pub work_in: WorkIn,
    /// The branch a task's worktree starts from, and its change goes back into, or the branch
    /// the checkout switches to. `None` for the default branch, or the checkout's own.
    pub from: Option<String>,
    /// The new worktree's branch; Ferro names one when `None`.
    #[serde(default)]
    pub branch_name: Option<String>,
    /// Files added with `attachment.add` that go with the first message.
    #[serde(default)]
    pub attachments: Vec<AttachmentId>,
    /// The agent, by name, whose instructions the thread follows.
    #[serde(default)]
    pub agent: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ThreadEvents {
    pub thread: ThreadId,
    /// Only events with a higher `seq`; 0 for all of them.
    pub after: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SendTurn {
    pub thread: ThreadId,
    pub prompt: String,
    #[serde(default)]
    pub mode: SendMode,
    /// Files added with `attachment.add` that go with the message.
    #[serde(default)]
    pub attachments: Vec<AttachmentId>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct InterruptTurn {
    pub thread: ThreadId,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RewindTurn {
    pub thread: ThreadId,
    /// The first turn to take back; it and every later one go.
    pub turn: TurnId,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ForkTurn {
    pub thread: ThreadId,
    /// The last turn the fork keeps; it and every earlier one carry over.
    pub turn: TurnId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AnswerRequest {
    pub thread: ThreadId,
    /// The request's `id`.
    pub request: String,
    pub answer: Answer,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ThreadRef {
    pub thread: ThreadId,
}

/// Another model of the thread's own agent, for the turns after this.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SetModel {
    pub thread: ThreadId,
    pub model: String,
    pub effort: Option<Effort>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RenameThread {
    pub thread: ThreadId,
    /// Trimmed, with runs of whitespace made one space; 1 to 120 characters.
    pub title: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PinThread {
    pub thread: ThreadId,
    pub pinned: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct DeleteThread {
    pub thread: ThreadId,
    /// For a goal: what happens to the threads its tasks started. Keeping them is the default.
    pub tasks: Option<GoalTasks>,
}

/// What deleting a goal does to the threads its tasks started.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum GoalTasks {
    /// They carry on as threads of their own.
    Keep,
    /// They are deleted too, worktrees and branches with them.
    Delete,
}
