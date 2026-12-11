//! Messages the user lines up while a thread works, sent one at a time as it frees up.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{Attachment, PromptId, ThreadId};

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Queue {
    /// In the order they'll be sent.
    pub prompts: Vec<QueuedPrompt>,
    /// Held after the user stopped a turn or one failed, until they resume it.
    pub paused: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct QueuedPrompt {
    pub id: PromptId,
    pub prompt: String,
    #[serde(default)]
    pub attachments: Vec<Attachment>,
}

/// What a message does when the thread is already working.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum SendMode {
    /// Starts a turn; refused while one runs.
    #[default]
    Now,
    /// Waits for the work to finish, or starts a turn at once if there is none.
    Queue,
    /// Goes to the running turn, which the agent reads at its next step.
    Steer,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct QueuedRef {
    pub thread: ThreadId,
    pub id: PromptId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct EditQueued {
    pub thread: ThreadId,
    pub id: PromptId,
    pub prompt: String,
}
