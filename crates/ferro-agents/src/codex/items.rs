use serde_json::Value;

use ferro_protocol::{
    AgentRequest, Item, ItemKind, ItemStatus, PlanStep, RequestKind, StepStatus, Tool, ToolKind,
};

/// Codex's `ThreadItem` in Ferro's terms; `None` for items the thread doesn't show,
/// such as the user's own message, which Ferro already has.
pub(super) fn item(value: &Value, finished: bool) -> Option<Item> {
    let id = value["id"].as_str()?.to_string();
    let text = |key: &str| value[key].as_str().unwrap_or_default().to_string();
    let kind = match value["type"].as_str()? {
        // A plan-mode proposal streams as a message and, once written, waits for
        // the user's review in its place.
        "plan" if finished => ItemKind::Request(AgentRequest {
            id: id.clone(),
            kind: RequestKind::PlanReview {
                markdown: text("text"),
            },
            answer: None,
        }),
        "agentMessage" | "plan" => ItemKind::AssistantMessage { text: text("text") },
        "reasoning" => ItemKind::Reasoning {
            text: joined(&value["summary"])
                .or_else(|| joined(&value["content"]))
                .unwrap_or_default(),
        },
        "commandExecution" => ItemKind::Tool(command(value)),
        "fileChange" => ItemKind::Tool(file_change(&value["changes"])),
        "mcpToolCall" => ItemKind::Tool(Tool {
            kind: ToolKind::Other,
            target: format!("{}.{}", text("server"), text("tool")),
            report: None,
        }),
        "dynamicToolCall" => ItemKind::Tool(Tool {
            kind: ToolKind::Other,
            target: text("tool"),
            report: None,
        }),
        "webSearch" => ItemKind::Tool(Tool {
            kind: ToolKind::Web,
            target: text("query"),
            report: None,
        }),
        "collabAgentToolCall" => ItemKind::Tool(Tool {
            kind: ToolKind::Agent { steps: 0 },
            target: text("prompt"),
            report: None,
        }),
        "contextCompaction" => ItemKind::Compaction,
        _ => return None,
    };
    let status = match value["status"].as_str() {
        Some("failed" | "declined") => ItemStatus::Failed,
        _ if finished => ItemStatus::Done,
        _ => ItemStatus::Running,
    };
    Some(Item { id, status, kind })
}

/// A turn's plan, from `turn/plan/updated`.
pub(super) fn plan(steps: &Value) -> Vec<PlanStep> {
    steps
        .as_array()
        .into_iter()
        .flatten()
        .map(|step| PlanStep {
            text: step["step"].as_str().unwrap_or_default().to_string(),
            status: match step["status"].as_str() {
                Some("completed") => StepStatus::Done,
                Some("inProgress") => StepStatus::Active,
                _ => StepStatus::Pending,
            },
        })
        .collect()
}

/// The command as the agent wrote it, without the login shell Codex wraps it in.
pub(super) fn unwrap_shell(command: &str) -> &str {
    ["/bin/zsh -lc ", "/bin/bash -lc ", "bash -lc ", "zsh -lc "]
        .iter()
        .find_map(|prefix| command.strip_prefix(prefix))
        .map_or(command, |inner| {
            inner
                .strip_prefix('"')
                .and_then(|inner| inner.strip_suffix('"'))
                .or_else(|| {
                    inner
                        .strip_prefix('\'')
                        .and_then(|inner| inner.strip_suffix('\''))
                })
                .unwrap_or(inner)
        })
}

/// Codex tags commands that only read or search, so they show as such.
fn command(value: &Value) -> Tool {
    let command = unwrap_shell(value["command"].as_str().unwrap_or_default()).to_string();
    let actions = value["commandActions"].as_array();
    let single = actions
        .filter(|actions| actions.len() == 1)
        .map(|actions| &actions[0]);
    let field = |action: &Value, key: &str| action[key].as_str().map(str::to_string);
    match single.map(|action| (action["type"].as_str(), action)) {
        Some((Some("read"), action)) => Tool {
            kind: ToolKind::Read,
            target: field(action, "path").unwrap_or(command),
            report: None,
        },
        Some((Some("search" | "listFiles"), action)) => Tool {
            kind: ToolKind::Search,
            target: field(action, "query")
                .or_else(|| field(action, "path"))
                .unwrap_or(command),
            report: None,
        },
        _ => Tool {
            kind: ToolKind::Command,
            target: command,
            report: None,
        },
    }
}

fn file_change(changes: &Value) -> Tool {
    let changes = changes.as_array().map_or(&[][..], Vec::as_slice);
    let (added, removed) = changes
        .iter()
        .map(|change| line_counts(change["diff"].as_str().unwrap_or_default()))
        .fold((0, 0), |(added, removed), (a, r)| (added + a, removed + r));
    let target = match changes {
        [] => String::new(),
        [only] => only["path"].as_str().unwrap_or_default().to_string(),
        [first, rest @ ..] => format!(
            "{} and {} more",
            first["path"].as_str().unwrap_or_default(),
            rest.len()
        ),
    };
    Tool {
        kind: ToolKind::Edit { added, removed },
        target,
        report: None,
    }
}

/// Lines added and removed in a unified diff.
fn line_counts(diff: &str) -> (u32, u32) {
    diff.lines().fold((0, 0), |(added, removed), line| {
        if line.starts_with("+++") || line.starts_with("---") {
            (added, removed)
        } else if line.starts_with('+') {
            (added + 1, removed)
        } else if line.starts_with('-') {
            (added, removed + 1)
        } else {
            (added, removed)
        }
    })
}

fn joined(parts: &Value) -> Option<String> {
    let text: Vec<&str> = parts
        .as_array()?
        .iter()
        .filter_map(|part| part.as_str().or_else(|| part["text"].as_str()))
        .collect();
    (!text.is_empty()).then(|| text.join("\n\n"))
}
