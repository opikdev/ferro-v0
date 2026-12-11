use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{Millis, TerminalId, ThreadId};

/// What a terminal is for, which decides what it runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum TerminalPurpose {
    /// The user's login shell in the worktree.
    Shell,
    /// The project's dev script.
    DevServer,
    /// A setup step, such as signing an agent in; it belongs to no thread.
    Setup,
}

/// Where a terminal's program is in its life, decided by the daemon so every client agrees.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum TerminalState {
    /// A dev server that hasn't printed its address yet.
    Starting,
    Running,
    /// Stopped by the user.
    Stopped,
    /// Ended by itself, with code 0.
    Exited,
    /// Ended by itself with another code, or killed by a signal it didn't ask for.
    Crashed,
}

impl TerminalState {
    #[must_use]
    pub fn ended(self) -> bool {
        matches!(self, Self::Stopped | Self::Exited | Self::Crashed)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Terminal {
    pub id: TerminalId,
    /// The thread whose worktree it runs in; `None` for a setup step.
    pub thread: Option<ThreadId>,
    pub purpose: TerminalPurpose,
    /// What it runs, as the user would type it.
    pub command: String,
    pub state: TerminalState,
    /// How it ended: its exit code, or 128 plus the signal that killed it. `None` while it runs.
    pub exit_code: Option<i32>,
    /// The local web addresses it printed, first seen first.
    pub urls: Vec<String>,
    /// The port given to a dev server in `PORT`, the same for the thread across restarts.
    pub port: Option<u16>,
    /// Whether a shell runs a command of the user's, so restarting it would stop that command.
    pub busy: bool,
    /// When the program now running started; a restart starts it again.
    pub started_at: Millis,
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
