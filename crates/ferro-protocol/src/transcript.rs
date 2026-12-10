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
    /// Still running when its turn was stopped: it neither finished nor failed.
    Interrupted,
    /// The user said no when the agent asked to run it.
    Denied,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ItemKind {
    UserMessage { text: String },
    AssistantMessage { text: String },
    Reasoning { text: String },
    Tool(Box<Tool>),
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
    /// The end of what a command or a lookup printed, at most `OUTPUT_LIMIT` bytes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub output: Option<String>,
    /// How a command exited, when the agent says.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub exit_code: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional, type = "number")]
    pub duration_ms: Option<u64>,
    /// An edit as a unified diff.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub diff: Option<String>,
    /// The one file a read or an edit touched, as the agent named it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub path: Option<String>,
    /// The MCP server a tool came from.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub server: Option<String>,
    /// The model a helper ran on.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub model: Option<String>,
    /// The helper that made this call, by its item id; a helper's own steps nest under it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub parent: Option<String>,
}

/// The most of a tool's output a transcript keeps: the end, where results and errors are.
pub const OUTPUT_LIMIT: usize = 32 * 1024;

impl Tool {
    #[must_use]
    pub fn new(kind: ToolKind, target: impl Into<String>) -> Self {
        Self {
            kind,
            target: target.into(),
            report: None,
            output: None,
            exit_code: None,
            duration_ms: None,
            diff: None,
            path: None,
            server: None,
            model: None,
            parent: None,
        }
    }
}

/// The last `OUTPUT_LIMIT` bytes of `text`, cut on a line boundary when one is near.
#[must_use]
pub fn output_tail(text: &str) -> String {
    let text = text.trim_end();
    if text.len() <= OUTPUT_LIMIT {
        return text.to_string();
    }
    let mut start = text.len() - OUTPUT_LIMIT;
    while !text.is_char_boundary(start) {
        start += 1;
    }
    let tail = &text[start..];
    tail.find('\n')
        .map_or(tail, |newline| &tail[newline + 1..])
        .to_string()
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
    /// A tool from an MCP server, which `Tool.server` names.
    Mcp,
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn long_output_keeps_its_end_from_a_whole_line() {
        let line = "x".repeat(99);
        let text = format!("first\n{}last", format!("{line}\n").repeat(400));
        let tail = output_tail(&text);
        assert!(tail.len() <= OUTPUT_LIMIT);
        assert!(tail.starts_with(&line), "starts on a whole line");
        assert!(tail.ends_with("last"));
        assert_eq!(output_tail("short\n"), "short");
    }
}
