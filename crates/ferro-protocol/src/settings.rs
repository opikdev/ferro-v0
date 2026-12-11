use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{ProjectId, ThreadId};

/// Of a cap, the share spent at which Ferro warns.
pub const DEFAULT_WARN_AT: u8 = 80;
/// Tasks agents work on at once in one project, unless the user says otherwise.
pub const DEFAULT_TASKS_AT_ONCE: u8 = 2;

/// What ferrod applies to every project.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    /// How much agents may do without asking.
    pub access: Access,
    /// The most Ferro spends on its own in a day, in millionths of a US dollar. Once it is
    /// reached, nothing starts by itself until the next day; what the user sends still runs.
    pub daily_budget: Option<u64>,
    /// The most one thread spends before Ferro stops starting work in it by itself, in
    /// millionths of a US dollar.
    #[serde(default)]
    pub thread_budget: Option<u64>,
    /// The percentage of a cap at which Ferro warns.
    #[serde(default = "default_warn_at")]
    pub warn_at: u8,
    /// How many of a project's tasks agents work on at once.
    #[serde(default = "default_tasks_at_once")]
    pub tasks_at_once: u8,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            access: Access::default(),
            daily_budget: None,
            thread_budget: None,
            warn_at: DEFAULT_WARN_AT,
            tasks_at_once: DEFAULT_TASKS_AT_ONCE,
        }
    }
}

const fn default_warn_at() -> u8 {
    DEFAULT_WARN_AT
}

const fn default_tasks_at_once() -> u8 {
    DEFAULT_TASKS_AT_ONCE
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

/// Spend crossed the share of a cap the user wants to be warned at.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct BudgetWarned {
    /// The thread whose own cap it is; `None` for today's cap across all projects.
    pub thread: Option<ThreadId>,
    /// Percent of the cap spent so far.
    pub percent: u8,
}

/// What agents spent on one day, by the user's clock, per project.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SpendDay {
    /// As `YYYY-MM-DD`.
    pub date: String,
    /// Projects that spent anything that day.
    pub projects: Vec<ProjectSpend>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSpend {
    pub project: ProjectId,
    /// In millionths of a US dollar.
    #[ts(type = "number")]
    pub micros: u64,
}
