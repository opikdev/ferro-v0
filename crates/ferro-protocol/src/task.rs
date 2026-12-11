use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{Millis, ProjectId, TaskId, ThreadId};

/// One piece of a goal, as the Planner proposed it. It becomes a thread of its own when it starts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub id: TaskId,
    /// The goal thread it came from.
    pub goal: ThreadId,
    pub project: ProjectId,
    pub title: String,
    /// What its thread is asked to do.
    pub prompt: String,
    /// What must be true for it to be done; the Reviewer checks the change against these.
    pub criteria: Vec<String>,
    /// Tasks that must merge before this one starts.
    pub blocked_by: Vec<TaskId>,
    pub state: TaskState,
    /// Its thread, once started.
    pub thread: Option<ThreadId>,
    pub created_at: Millis,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum TaskState {
    /// Proposed; waits for the user's approval.
    Draft,
    /// Starts when its blockers have merged and the project has a free slot.
    Approved,
    Started,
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
