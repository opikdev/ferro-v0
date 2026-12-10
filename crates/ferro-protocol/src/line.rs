use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::ThreadId;

/// The stations a thread can run down, in order. Which it visits depends on its workflow.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum Stage {
    /// The agent writes the change.
    Build,
    /// Ferro runs the project's checks; failures go back to the agent.
    Checks,
    /// A second agent, read-only, judges the change against the request.
    Review,
    /// Commit, push and open a pull request, or merge locally when there's no forge.
    Ship,
    /// Watch CI, fix what fails, and merge once it's green.
    Merge,
    /// Merged, or shipped as far as the workflow goes.
    Done,
}

/// How far Ferro takes a thread's change on its own.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum Workflow {
    /// Build, checks, review, ship and merge.
    Ship,
    /// Build, checks and ship; no review, and the merge is the user's.
    QuickFix,
}

impl Workflow {
    #[must_use]
    pub const fn stages(self) -> &'static [Stage] {
        match self {
            Self::Ship => &[
                Stage::Build,
                Stage::Checks,
                Stage::Review,
                Stage::Ship,
                Stage::Merge,
            ],
            Self::QuickFix => &[Stage::Build, Stage::Checks, Stage::Ship],
        }
    }

    #[must_use]
    pub fn has(self, stage: Stage) -> bool {
        self.stages().contains(&stage)
    }
}

/// Where a thread is on its workflow's line.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Line {
    pub workflow: Workflow,
    pub stage: Stage,
    /// Fix rounds Ferro has sent in a row since the user last wrote.
    pub rounds: u32,
    /// What the line waits on the user for; `None` while it can go on alone.
    pub gate: Option<Gate>,
    pub pr: Option<PullRequest>,
    /// Merge as soon as CI passes, without asking.
    pub merge_when_green: bool,
}

impl Line {
    #[must_use]
    pub const fn new(workflow: Workflow) -> Self {
        Self {
            workflow,
            stage: Stage::Build,
            rounds: 0,
            gate: None,
            pr: None,
            merge_when_green: false,
        }
    }
}

/// A decision the line leaves to the user.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Gate {
    /// Checks and review passed; shipping reaches outside the machine, so it waits for a click.
    Ship,
    /// CI passed, or there's no forge; merging is the user's call.
    Merge,
    /// The line can't go on by itself, for this reason.
    Stuck { reason: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PullRequest {
    pub number: u64,
    pub url: String,
    /// The commit CI last ran, or will run, on.
    pub head: String,
    pub ci: CiState,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum CiState {
    Pending,
    Passed,
    Failed,
}

/// One of the project's checks, as Ferro ran it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CheckResult {
    pub name: String,
    pub command: String,
    pub passed: bool,
    #[ts(type = "number")]
    pub duration_ms: u64,
    /// The end of what it printed, for a failure.
    pub output: String,
}

/// What the Reviewer made of the change.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Verdict {
    pub approved: bool,
    pub summary: String,
    /// What to change, each naming a file and line where it can.
    pub notes: Vec<String>,
}

/// A check a forge's CI ran on a pull request.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CiCheck {
    pub name: String,
    pub passed: bool,
    pub url: Option<String>,
}

/// Who wrote a turn's prompt.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum PromptSource {
    #[default]
    User,
    /// Ferro, sending failed checks back.
    Checks,
    /// Ferro, sending the Reviewer's notes back.
    Review,
    /// Ferro, sending failed CI back.
    Ci,
    /// Ferro, asking for the change to be rebased onto a base branch it conflicts with.
    Conflict,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct LineAction {
    pub thread: ThreadId,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SetMergeWhenGreen {
    pub thread: ThreadId,
    pub on: bool,
}
