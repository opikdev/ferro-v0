use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{
    AgentRequest, Effort, Line, Millis, ProjectId, Provider, Queue, RequestKind, ThreadId,
    ThreadKind,
};

/// Work with an agent in a checkout of its own: a task that ends in a change, or a goal the
/// Planner splits into tasks.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Thread {
    pub id: ThreadId,
    pub project: ProjectId,
    pub title: String,
    pub kind: ThreadKind,
    /// The goal whose task this thread works on.
    pub goal: Option<ThreadId>,
    pub provider: Provider,
    /// The agent's default when `None`.
    pub model: Option<String>,
    pub effort: Option<Effort>,
    /// The agent, by name, whose instructions it follows.
    pub agent: Option<String>,
    pub state: ThreadState,
    pub worktree: Worktree,
    /// Where its change is on the way to merged; `None` for a thread with no workflow.
    pub line: Option<Line>,
    pub created_at: Millis,
    pub updated_at: Millis,
    /// Put away by the user: left out of `thread.list`, and it can't run until restored.
    pub archived_at: Option<Millis>,
    /// Listed first in its group of the sidebar.
    pub pinned_at: Option<Millis>,
    /// What its agent is waiting on the user to answer; `None` unless it asked something.
    pub asks: Option<Ask>,
    #[serde(default)]
    pub queue: Queue,
}

/// An agent's open request in brief: enough for a list to say why the thread waits, and for a
/// notification to answer the simple ones.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Ask {
    /// Wants permission to do something.
    Approval {
        /// The request's id, to answer it with. Empty for a request asked before Ferro kept it.
        #[serde(default)]
        request: String,
        /// What will happen, as an imperative sentence: "Run the migrations".
        summary: String,
        /// The exact command or path, when there is one.
        #[serde(default)]
        detail: Option<String>,
    },
    /// Asks one or more questions.
    Question {
        #[serde(default)]
        request: String,
        prompts: Vec<String>,
        /// The options, when it's one question with one answer and few enough of them to offer
        /// as buttons; empty otherwise.
        #[serde(default)]
        choices: Vec<String>,
    },
    /// Wrote a plan and waits for it to be approved.
    PlanReview,
}

/// A question with more options than this is answered in its thread.
const MAX_CHOICES: usize = 2;

impl From<&AgentRequest> for Ask {
    fn from(request: &AgentRequest) -> Self {
        match &request.kind {
            RequestKind::Approval {
                summary, detail, ..
            } => Self::Approval {
                request: request.id.clone(),
                summary: summary.clone(),
                detail: detail.clone(),
            },
            RequestKind::Question { questions } => Self::Question {
                request: request.id.clone(),
                prompts: questions
                    .iter()
                    .map(|question| question.prompt.clone())
                    .collect(),
                choices: match questions.as_slice() {
                    [only] if !only.multiple && only.options.len() <= MAX_CHOICES => only
                        .options
                        .iter()
                        .map(|option| option.label.clone())
                        .collect(),
                    _ => Vec::new(),
                },
            },
            RequestKind::PlanReview { .. } => Self::PlanReview,
        }
    }
}

/// What the thread is doing, which decides where the sidebar lists it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum ThreadState {
    /// Waiting for the user's next message.
    Idle,
    Running,
    /// The agent can't go on until the user answers it.
    NeedsYou,
    /// The last turn failed or the agent stopped.
    Failed,
}

/// A git worktree on a branch of its own, made for one thread.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Worktree {
    pub path: PathBuf,
    pub branch: String,
    /// The commit it started from, which its changes are measured against.
    pub base: String,
    /// The branch it started from, which its change goes back into.
    pub target: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Question, QuestionOption};

    fn question(options: &[&str], multiple: bool) -> Question {
        Question {
            prompt: "Which one?".into(),
            header: None,
            options: options
                .iter()
                .map(|label| QuestionOption {
                    label: (*label).into(),
                    description: None,
                    preview: None,
                })
                .collect(),
            multiple,
        }
    }

    fn asked(questions: Vec<Question>) -> Ask {
        Ask::from(&AgentRequest {
            id: "q-1".into(),
            kind: RequestKind::Question { questions },
            answer: None,
        })
    }

    #[test]
    fn only_one_short_single_choice_question_offers_its_choices() {
        let choices = |ask: Ask| match ask {
            Ask::Question { choices, .. } => choices,
            other => panic!("expected a question, got {other:?}"),
        };
        assert_eq!(
            choices(asked(vec![question(&["Postgres", "SQLite"], false)])),
            ["Postgres", "SQLite"]
        );
        let none: [&str; 0] = [];
        assert_eq!(
            choices(asked(vec![question(&["A", "B", "C"], false)])),
            none,
            "too many to offer"
        );
        assert_eq!(
            choices(asked(vec![question(&["A", "B"], true)])),
            none,
            "several may be picked"
        );
        assert_eq!(
            choices(asked(vec![
                question(&["A", "B"], false),
                question(&["C", "D"], false)
            ])),
            none,
            "more than one question"
        );
    }
}
