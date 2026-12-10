use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{ContextUsage, Item, Millis, ThreadId, TurnId, TurnStatus};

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
#[serde(tag = "type", rename_all = "camelCase")]
pub enum EventBody {
    TurnStarted {
        turn: TurnId,
        prompt: String,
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
    },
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
