use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{TerminalId, ThreadId};

/// What a terminal is for, which decides what it runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum TerminalPurpose {
    /// The user's login shell in the worktree.
    Shell,
    /// The project's dev script.
    DevServer,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Terminal {
    pub id: TerminalId,
    pub thread: ThreadId,
    pub purpose: TerminalPurpose,
    /// What it runs, as the user would type it.
    pub command: String,
    /// The exit code once it has ended; `None` while it runs.
    pub exit_code: Option<i32>,
    /// Whether it has ended.
    pub ended: bool,
    /// The first local web address it printed, for a dev server's preview.
    pub url: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct TerminalSize {
    pub cols: u16,
    pub rows: u16,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct OpenTerminal {
    pub thread: ThreadId,
    pub purpose: TerminalPurpose,
    pub size: TerminalSize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ListTerminals {
    pub thread: ThreadId,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct TerminalRef {
    pub terminal: TerminalId,
}

/// The output a terminal kept, so a client that opens it late can draw what came before.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct TerminalScrollback {
    pub data: String,
    /// Where `data` ends in the terminal's output; later chunks start here or after.
    #[ts(type = "number")]
    pub end: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct WriteTerminal {
    pub terminal: TerminalId,
    pub data: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ResizeTerminal {
    pub terminal: TerminalId,
    pub size: TerminalSize,
}

/// Output a terminal printed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct TerminalOutput {
    pub terminal: TerminalId,
    /// Where `data` starts in the terminal's output, counted in bytes.
    #[ts(type = "number")]
    pub offset: u64,
    pub data: String,
}
