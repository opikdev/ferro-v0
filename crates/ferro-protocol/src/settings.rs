use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// What ferrod applies to every project.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    /// How much agents may do without asking.
    pub access: Access,
    /// The most Ferro spends on its own in a day, in millionths of a US dollar. Once it is
    /// reached, nothing starts by itself until the next day; what the user sends still runs.
    pub daily_budget: Option<u64>,
}

/// How much agents may do without asking.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum Access {
    /// Asks before every edit and command.
    Ask,
    /// Edits and runs what the agent's own checks find safe, and asks about the rest.
    #[default]
    Auto,
    /// Never asks.
    FullAccess,
}

/// What agents cost today, by the user's clock.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Spend {
    /// In millionths of a US dollar, at list price. Only agents that report a cost count.
    pub today: u64,
}
