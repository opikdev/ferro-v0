use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{
    Attachment, CheckResult, CiCheck, ContextUsage, Item, Millis, PromptSource, PullRequest,
    ThreadId, TurnId, TurnStatus, Verdict,
};

/// One entry in a thread's log. The log is the source of truth: a transcript is these, in order.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ThreadEvent {
    pub thread: ThreadId,
    /// Counts up from 1 within the thread, so a client can tell what it missed.
    pub seq: u64,
    pub at: Millis,
    pub body: EventBody,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum EventBody {
    TurnStarted {
        turn: TurnId,
        prompt: String,
        #[serde(default)]
        source: PromptSource,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        #[ts(optional, as = "Option<Vec<Attachment>>")]
        attachments: Vec<Attachment>,
    },
    /// The user's message to a running turn, which the agent reads at its next step.
    Steered {
        turn: TurnId,
        prompt: String,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        #[ts(optional, as = "Option<Vec<Attachment>>")]
        attachments: Vec<Attachment>,
    },
    /// A new or changed item, sent whole.
    Item {
        turn: TurnId,
        item: Item,
    },
    Context {
        usage: ContextUsage,
    },
    TurnEnded {
        turn: TurnId,
        status: TurnStatus,
        error: Option<String>,
        /// From the turn's start to its end. Missing in logs from before Ferro kept it.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional, type = "number")]
        duration_ms: Option<u64>,
        /// What the turn cost, in millionths of a US dollar, from agents that report it.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional, type = "number")]
        cost_micros: Option<u64>,
        /// The model that answered, as the agent names it.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        model: Option<String>,
    },
    /// Ferro started the project's setup command in the new worktree; the agent starts after it.
    SetupStarted {
        command: String,
    },
    /// The user skipped a setup that was still running, so the agent started without it.
    SetupSkipped {
        command: String,
    },
    /// Ferro ran the project's setup command in the new worktree, before the agent started.
    SetupRan {
        result: CheckResult,
    },
    /// The project's setup command didn't run: it waits until the user trusts the project's
    /// setup.
    SetupUntrusted {
        command: String,
    },
    /// Ferro ran the project's checks; `round` counts the fix rounds before this run.
    ChecksRan {
        round: u32,
        results: Vec<CheckResult>,
    },
    Reviewed {
        verdict: Verdict,
    },
    /// The change was committed, then pushed as a pull request when there's a forge.
    Shipped {
        commit: String,
        pr: Option<PullRequest>,
    },
    /// CI finished on a pull request's head commit.
    CiFinished {
        head: String,
        checks: Vec<CiCheck>,
    },
    Merged {
        into: String,
    },
    /// The line stopped and waits for the user, for this reason.
    LineStopped {
        reason: String,
    },
    /// The user took back `from` and every turn after it: the worktree went back to how it was
    /// before `from`, and the transcript drops those turns. The log keeps them.
    TurnsRewound {
        from: TurnId,
    },
    /// The events before this are `from`'s, up to the turn it was forked at; the files are as
    /// that turn left them.
    Forked {
        from: ThreadId,
        title: String,
    },
}

/// The latest line a running setup printed. Never logged: only the result is.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SetupOutput {
    pub thread: ThreadId,
    pub line: String,
}

/// Text streamed onto the end of an item. Never logged: the whole item follows as an event.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ItemDelta {
    pub thread: ThreadId,
    pub turn: TurnId,
    pub item: String,
    pub text: String,
}
