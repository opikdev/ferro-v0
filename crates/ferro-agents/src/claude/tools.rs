use serde_json::Value;

use ferro_protocol::{PlanStep, Question, QuestionOption, StepStatus, Tool, ToolKind};

/// How a Claude tool call shows in a thread.
pub(super) enum ToolUse {
    Tool(Tool),
    Plan(Vec<PlanStep>),
    /// Shown through the permission request it raises instead.
    AsRequest,
}

pub(super) fn classify(name: &str, input: &Value) -> ToolUse {
    let text = |key: &str| input.get(key).and_then(Value::as_str).unwrap_or_default();
    let tool = |kind, target: &str| {
        ToolUse::Tool(Tool {
            kind,
            target: target.to_string(),
            report: None,
        })
    };
    match name {
        "Bash" | "PowerShell" => tool(ToolKind::Command, text("command")),
        "Read" | "NotebookRead" => tool(ToolKind::Read, text("file_path")),
        "Write" => tool(
            ToolKind::Edit {
                added: line_count(text("content")),
                removed: 0,
            },
            text("file_path"),
        ),
        "Edit" => tool(
            ToolKind::Edit {
                added: line_count(text("new_string")),
                removed: line_count(text("old_string")),
            },
            text("file_path"),
        ),
        "MultiEdit" => {
            let (added, removed) = input
                .get("edits")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .fold((0, 0), |(added, removed), edit| {
                    let field = |key| edit.get(key).and_then(Value::as_str).unwrap_or_default();
                    (
                        added + line_count(field("new_string")),
                        removed + line_count(field("old_string")),
                    )
                });
            tool(ToolKind::Edit { added, removed }, text("file_path"))
        }
        "NotebookEdit" => tool(
            ToolKind::Edit {
                added: 0,
                removed: 0,
            },
            text("notebook_path"),
        ),
        "Grep" | "Glob" => tool(ToolKind::Search, text("pattern")),
        "WebFetch" => tool(ToolKind::Web, text("url")),
        "WebSearch" => tool(ToolKind::Web, text("query")),
        "Task" | "Agent" => tool(ToolKind::Agent { steps: 0 }, text("description")),
        "TodoWrite" => ToolUse::Plan(todos(input)),
        "AskUserQuestion" | "ExitPlanMode" => ToolUse::AsRequest,
        other => tool(ToolKind::Other, other),
    }
}

/// A sentence for an approval card, and the exact command or path it is about.
pub(super) fn approval(name: &str, input: &Value) -> (ToolKind, String, Option<String>) {
    let description = input.get("description").and_then(Value::as_str);
    match classify(name, input) {
        ToolUse::Tool(tool) => {
            let summary = match (tool.kind, description) {
                (_, Some(description)) => description.to_string(),
                (ToolKind::Command, None) => "Run a command".to_string(),
                (ToolKind::Edit { .. }, None) => "Edit a file".to_string(),
                (ToolKind::Read, None) => "Read a file".to_string(),
                (ToolKind::Web, None) => "Use the web".to_string(),
                _ => format!("Use {name}"),
            };
            let detail = (!tool.target.is_empty()).then_some(tool.target);
            (tool.kind, summary, detail)
        }
        ToolUse::Plan(_) | ToolUse::AsRequest => (ToolKind::Other, format!("Use {name}"), None),
    }
}

pub(super) fn questions(input: &Value) -> Vec<Question> {
    input
        .get("questions")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|question| {
            let text = |key| {
                question
                    .get(key)
                    .and_then(Value::as_str)
                    .map(str::to_string)
            };
            Question {
                prompt: text("question").unwrap_or_default(),
                header: text("header"),
                multiple: question
                    .get("multiSelect")
                    .and_then(Value::as_bool)
                    .unwrap_or(false),
                options: question
                    .get("options")
                    .and_then(Value::as_array)
                    .into_iter()
                    .flatten()
                    .map(|option| QuestionOption {
                        label: option
                            .get("label")
                            .and_then(Value::as_str)
                            .unwrap_or_default()
                            .to_string(),
                        description: option
                            .get("description")
                            .and_then(Value::as_str)
                            .map(str::to_string),
                        preview: option
                            .get("preview")
                            .and_then(Value::as_str)
                            .filter(|preview| !preview.trim().is_empty())
                            .map(str::to_string),
                    })
                    .collect(),
            }
        })
        .collect()
}

fn todos(input: &Value) -> Vec<PlanStep> {
    input
        .get("todos")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|todo| {
            let field = |key| todo.get(key).and_then(Value::as_str).unwrap_or_default();
            PlanStep {
                text: field("content").to_string(),
                status: match field("status") {
                    "completed" => StepStatus::Done,
                    "in_progress" => StepStatus::Active,
                    _ => StepStatus::Pending,
                },
            }
        })
        .collect()
}

fn line_count(text: &str) -> u32 {
    u32::try_from(text.lines().count()).unwrap_or(u32::MAX)
}

#[cfg(test)]
mod tests;
