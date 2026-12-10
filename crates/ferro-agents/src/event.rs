use ferro_protocol::{ContextUsage, Item, TurnStatus};

/// What an agent adapter reports, in the same terms for every agent.
#[derive(Debug, Clone, PartialEq)]
pub enum AgentEvent {
    /// The agent's own id for this session, to resume it later.
    Session(String),
    /// A new or changed item, sent whole.
    Item(Item),
    /// Text streamed onto the end of an item; the whole item follows as `Item`.
    Delta {
        item: String,
        text: String,
    },
    Context(ContextUsage),
    /// What the turn cost, in millionths of a US dollar at list price. Only agents that report
    /// a cost send it.
    Spent(u64),
    /// The model that answered the turn, as the agent names it; sent before the turn ends.
    Model(String),
    /// The agent no longer has the session Ferro asked it to resume, so the next turn has to
    /// start a new one.
    SessionLost,
    TurnEnded {
        status: TurnStatus,
        error: Option<String>,
    },
    /// The agent stopped; the session can't take another turn.
    Exited {
        error: Option<String>,
    },
}
