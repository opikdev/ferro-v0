use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{Answer, Effort, ProjectId, Runtime, ThreadId, ThreadKind, Workflow};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AddProject {
    /// Any folder inside the repository.
    pub path: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CreateThread {
    pub project: ProjectId,
    /// The first message, which also names the thread.
    pub prompt: String,
    pub runtime: Runtime,
    pub model: Option<String>,
    pub effort: Option<Effort>,
    /// How far Ferro takes the change on its own; `None` leaves it to the user.
    pub workflow: Option<Workflow>,
    pub kind: ThreadKind,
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
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct InterruptTurn {
    pub thread: ThreadId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AnswerRequest {
    pub thread: ThreadId,
    /// The request's `id`.
    pub request: String,
    pub answer: Answer,
}
