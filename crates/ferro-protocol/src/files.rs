use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{FileStatus, ThreadId};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ListFiles {
    pub thread: ThreadId,
}

/// A file in a thread's worktree: tracked, or new and not ignored.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeFile {
    /// Relative to the worktree, with `/` between folders.
    pub path: String,
    /// How it differs from the last commit; `None` when it doesn't.
    pub status: Option<FileStatus>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ReadFile {
    pub thread: ThreadId,
    /// Relative to the worktree.
    pub path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum FileContent {
    Text {
        text: String,
        /// The file was too big to send whole; `text` is its start.
        truncated: bool,
        /// The whole file's size in bytes.
        #[ts(type = "number")]
        size: u64,
    },
    Binary {
        #[ts(type = "number")]
        size: u64,
    },
    /// An image small enough to show, as its media type and its bytes in base64.
    Image {
        mime: String,
        data: String,
        #[ts(type = "number")]
        size: u64,
    },
}
