use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// One step of a turn: a message, a tool call, a plan, a request for the user.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    /// Unique within its turn; taken from the agent's own ids where it has them.
    pub id: String,
    pub status: ItemStatus,
    pub kind: ItemKind,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum ItemStatus {
    Running,
    Done,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ItemKind {
    UserMessage { text: String },
    AssistantMessage { text: String },
    Reasoning { text: String },
    Tool(Tool),
    Plan { steps: Vec<PlanStep> },
    Request(AgentRequest),
    Compaction,
    Error { message: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Tool {
    pub kind: ToolKind,
    /// What the tool acted on: a command, a path, a pattern.
    pub target: String,
    /// What a helper sent back once it finished.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub report: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ToolKind {
    Command,
    Read,
    Edit {
        added: u32,
        removed: u32,
    },
    Search,
    Web,
    /// A helper: a subagent the agent hands part of the work to.
    Agent {
        /// Tool calls the helper has made so far.
        #[serde(default)]
        steps: u32,
    },
    Other,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PlanStep {
    pub text: String,
    pub status: StepStatus,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum StepStatus {
    Pending,
    Active,
    Done,
}

/// Something the agent can't continue without.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AgentRequest {
    /// The agent's id for the request, used to send the answer back.
    pub id: String,
    pub kind: RequestKind,
    pub answer: Option<Answer>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum RequestKind {
    Approval {
        tool: ToolKind,
        /// A sentence saying what will happen.
        summary: String,
        /// The exact command or path, when there is one.
        detail: Option<String>,
    },
    Question {
        questions: Vec<Question>,
    },
    PlanReview {
        markdown: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Question {
    pub prompt: String,
    pub header: Option<String>,
    pub options: Vec<QuestionOption>,
    pub multiple: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct QuestionOption {
    /// As the agent wrote it, which is what the answer sends back.
    pub label: String,
    pub description: Option<String>,
    /// What choosing it looks like, as Markdown. Only Claude sends one.
    pub preview: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Answer {
    Allow,
    /// Allow this and the same kind of request for the rest of the session.
    AllowAlways,
    Deny,
    /// One list of chosen labels, or free text, per question, in order.
    Answers {
        answers: Vec<Vec<String>>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum TurnStatus {
    Running,
    Completed,
    Interrupted,
    Failed,
}

/// How full the agent's context window is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ContextUsage {
    pub used: u64,
    pub window: u64,
}
