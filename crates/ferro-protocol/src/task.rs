use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{Effort, Millis, ProjectId, Provider, TaskId, ThreadId, Workflow};

/// A piece of the project's work, tracked on the Board. The user or the Planner makes it; it
/// becomes a thread of its own when an agent starts on it. A goal is a task with children.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub id: TaskId,
    pub project: ProjectId,
    /// Counts up per project and is never reused, so a task can be named as `FER-12`.
    pub number: u32,
    pub title: String,
    /// What its agent is asked to do; it reads this with no other context.
    pub description: String,
    /// What must be true for it to be done; the Reviewer checks the change against these.
    pub criteria: Vec<String>,
    pub priority: Priority,
    /// The goal it is a piece of. Only one level: a task with a parent has no children.
    pub parent: Option<TaskId>,
    /// Tasks that must be done before this one starts.
    pub blocked_by: Vec<TaskId>,
    pub status: TaskStatus,
    pub delegate: Delegate,
    /// How its thread takes the change to done.
    pub workflow: Workflow,
    /// The agent that works on it, unless it is the user's.
    pub provider: Provider,
    pub model: Option<String>,
    pub effort: Option<Effort>,
    pub made_by: MadeBy,
    /// Its place among tasks of the same priority, lowest first.
    #[ts(type = "number")]
    pub rank: i64,
    /// Its thread once started; for a goal, the thread where the user talks with the Planner.
    pub thread: Option<ThreadId>,
    /// The task whose agent filed it, for a follow-up an agent found along the way.
    pub source: Option<TaskId>,
    /// The agent, by name, that does it when `delegate` is an agent.
    pub agent: Option<String>,
    pub created_at: Millis,
    pub updated_at: Millis,
}

/// Where a task stands. While it is `Started`, its thread says what it is doing.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum TaskStatus {
    /// Made by an agent or the Planner; waits for the user to accept it.
    Triage,
    /// Kept for later; nothing starts it.
    Backlog,
    /// Starts once nothing blocks it and the project has a free slot, if an agent does it.
    Todo,
    Started,
    Done,
    Canceled,
}

impl TaskStatus {
    /// Whether the task no longer holds back the tasks waiting for it.
    #[must_use]
    pub const fn is_closed(self) -> bool {
        matches!(self, Self::Done | Self::Canceled)
    }
}

/// Linear's scale, so it reads the same to people who use it.
#[derive(
    Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, TS,
)]
#[serde(rename_all = "camelCase")]
pub enum Priority {
    Urgent,
    High,
    Medium,
    Low,
    #[default]
    None,
}

/// Who does the work.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum Delegate {
    /// An agent, in a thread Ferro starts when the task is ready.
    #[default]
    Agent,
    /// The user, by hand; Ferro never starts it.
    You,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum MadeBy {
    You,
    Planner,
    /// An agent at work on another task, which filed it as a follow-up.
    Agent,
}

/// A task the user adds on the Board.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct NewTask {
    pub project: ProjectId,
    #[serde(flatten)]
    pub fields: TaskFields,
    /// `Todo` or `Backlog`.
    pub status: TaskStatus,
}

/// What the user can change on a task that hasn't started.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct TaskFields {
    pub title: String,
    pub description: String,
    pub criteria: Vec<String>,
    pub priority: Priority,
    pub parent: Option<TaskId>,
    pub blocked_by: Vec<TaskId>,
    pub delegate: Delegate,
    pub workflow: Workflow,
    pub provider: Provider,
    pub model: Option<String>,
    pub effort: Option<Effort>,
    /// The agent, by name, that does it when `delegate` is an agent.
    #[serde(default)]
    pub agent: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct EditTask {
    pub task: TaskId,
    #[serde(flatten)]
    pub fields: TaskFields,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SetTaskStatus {
    pub task: TaskId,
    /// `Backlog`, `Todo`, `Done` or `Canceled`; a task starts with `task.start`.
    pub status: TaskStatus,
}

/// Moves a task within its priority: just above `before`, or to the end.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct MoveTask {
    pub task: TaskId,
    pub before: Option<TaskId>,
}

/// What a thread is for.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum ThreadKind {
    /// Work that ends in a change.
    #[default]
    Task,
    /// A larger aim the Planner splits into tasks; it reads the project and changes nothing.
    Goal,
}

/// Where a task's agent works.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum WorkIn {
    /// A new worktree on a branch of its own, so it can't touch the user's checkout.
    #[default]
    Worktree,
    /// The project's own checkout, on whichever branch the user picks. One thread at a time.
    Checkout,
}

/// An open issue on the project's forge, to start work from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Issue {
    pub number: u64,
    pub title: String,
    pub body: String,
    pub url: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct TaskRef {
    pub task: TaskId,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct GoalRef {
    pub goal: ThreadId,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ProjectRef {
    pub project: ProjectId,
}
