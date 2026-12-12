use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{Millis, ThreadId, TurnId};

/// Which changes to show for a thread.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ChangeScope {
    /// What the agent changed during one turn.
    Turn { turn: TurnId },
    /// What isn't committed yet, new files included.
    Uncommitted,
    /// Everything the thread's branch adds to the commit it started from, uncommitted work
    /// included.
    Branch,
    /// What commits on the thread's branch made, from `first` to `last` with both included; one
    /// commit when they are the same.
    Commits { first: String, last: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct GetChanges {
    pub thread: ThreadId,
    pub scope: ChangeScope,
    /// Leaves out changes to whitespace alone, as `git diff -w` does.
    #[serde(default)]
    pub ignore_whitespace: bool,
}

/// One file's part of a diff.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct FileChange {
    pub path: String,
    /// Where a renamed file was before.
    pub old_path: Option<String>,
    pub status: FileStatus,
    pub added: u32,
    pub removed: u32,
    /// Git can't show the lines, so the patch has no hunks.
    pub binary: bool,
    /// The diff was too long to send whole; the patch stops early, though the counts are whole.
    pub truncated: bool,
    /// How alike a renamed file still is to what it was, in percent.
    pub similarity: Option<u8>,
    /// The file's mode before and after, such as `100644`, when it changed.
    pub old_mode: Option<String>,
    pub new_mode: Option<String>,
    /// The file's part of git's unified diff, from its `diff --git` line on.
    pub patch: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum FileStatus {
    Added,
    Modified,
    Deleted,
    Renamed,
}

/// A commit on a thread's branch, which the changes can be narrowed to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct BranchCommit {
    pub sha: String,
    pub subject: String,
    pub author: String,
    pub time: Millis,
    pub added: u32,
    pub removed: u32,
}

/// A file as it was on each side of a change, for showing the lines a diff leaves out.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct GetFileSides {
    pub thread: ThreadId,
    pub scope: ChangeScope,
    pub path: String,
    /// Where the file was before, when it was renamed.
    pub old_path: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct FileSides {
    /// `None` when the file didn't exist before.
    pub old: Option<String>,
    /// `None` when the file no longer exists.
    pub new: Option<String>,
}

/// Puts an uncommitted change back the way the last commit has it: a whole file, or one hunk of
/// its uncommitted diff.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RevertChange {
    pub thread: ThreadId,
    pub path: String,
    /// Which hunk, counted from 0; the whole file when `None`.
    pub hunk: Option<u32>,
}

/// How to take a revert back: the files it touched, as a snapshot made just before it held them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RevertUndo {
    pub thread: ThreadId,
    pub snapshot: String,
    pub paths: Vec<String>,
}
