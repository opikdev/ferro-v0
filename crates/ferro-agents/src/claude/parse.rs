use std::collections::{BTreeMap, HashMap};

use serde_json::Value;

use ferro_protocol::{
    AgentRequest, ContextUsage, Effort, Item, ItemKind, ItemStatus, ProviderModel, RequestKind,
    ToolKind, TurnStatus,
};

use super::plan::Plan;
use super::results;
use super::tools::{self, ToolUse};
use crate::AgentEvent;

const MICROS_PER_DOLLAR: f64 = 1_000_000.0;
const HANDBACK: &str = "SubagentHandback";

/// Claude deletes old transcripts, so a thread can outlive its conversation.
const LOST_SESSION: &str = "Claude no longer has this conversation. Retry to start it over \
                            without the earlier turns.";

/// What one line of Claude's output means.
#[derive(Debug, PartialEq)]
pub(super) enum Output {
    Event(AgentEvent),
    /// A permission request to remember until the user answers it.
    Pending(PendingRequest),
    /// Claude took a message the user wrote, by the message's uuid.
    Echo(String),
}

#[derive(Clone, Debug, PartialEq)]
pub(super) struct PendingRequest {
    pub id: String,
    pub tool: String,
    pub input: Value,
    /// Rules Claude offers to add if the user allows this for the session.
    pub suggestions: Value,
}

/// Turns Claude's stream-json output into agent events. Text streams in through
/// `stream_event` deltas; each finished block then arrives again as an `assistant`
/// message, which settles the item.
#[derive(Default)]
pub(super) struct Parser {
    message: Option<String>,
    model: Option<String>,
    /// The current message's streamed blocks, by index.
    blocks: BTreeMap<u64, Block>,
    /// Snapshots seen without a streamed block, used to make their ids unique.
    unstreamed: usize,
    /// Tool calls waiting for their result, by tool-use id.
    tools: HashMap<String, Item>,
    used: Option<u64>,
    window: Option<u64>,
    compactions: usize,
    /// Claude reports the session's cost so far, so a turn's cost is the difference.
    session_cost: f64,
    plan: Plan,
}

struct Block {
    item: String,
    kind: BlockKind,
    settled: bool,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum BlockKind {
    Text,
    Thinking,
    ToolUse,
}

impl Parser {
    pub(super) fn line(&mut self, line: &str) -> Vec<Output> {
        let Ok(message) = serde_json::from_str::<Value>(line) else {
            return Vec::new();
        };
        // A helper's own messages: only its tool calls show, nested under it.
        if let Some(parent) = message.get("parent_tool_use_id").and_then(Value::as_str) {
            let events = match str_at(&message, "type") {
                "assistant" => self.helper_calls(&message, parent),
                "user" => self.tool_results(&message),
                _ => Vec::new(),
            };
            return events.into_iter().map(Output::Event).collect();
        }
        let events = match str_at(&message, "type") {
            "system" => self.system(&message),
            "stream_event" => message
                .get("event")
                .map_or_else(Vec::new, |event| self.stream(event)),
            "assistant" => self.assistant(&message),
            "user" => {
                let mut outputs: Vec<Output> = self
                    .tool_results(&message)
                    .into_iter()
                    .map(Output::Event)
                    .collect();
                // Tool results carry uuids too; they never match a steer's.
                let uuid = message.get("uuid").and_then(Value::as_str);
                outputs.extend(uuid.map(|uuid| Output::Echo(uuid.to_string())));
                return outputs;
            }
            "result" => self.result(&message),
            "control_request" => return Self::control_request(&message),
            _ => Vec::new(),
        };
        events.into_iter().map(Output::Event).collect()
    }

    fn system(&mut self, message: &Value) -> Vec<AgentEvent> {
        match str_at(message, "subtype") {
            "init" => message
                .get("session_id")
                .and_then(Value::as_str)
                .map(|id| AgentEvent::Session(id.to_string()))
                .into_iter()
                .collect(),
            "status" if str_at(message, "status") == "compacting" => {
                self.compactions += 1;
                vec![self.compaction(ItemStatus::Running)]
            }
            "compact_boundary" => {
                if self.compactions == 0 {
                    self.compactions = 1;
                }
                self.used = message
                    .pointer("/compact_metadata/post_tokens")
                    .and_then(Value::as_u64);
                let mut events = vec![self.compaction(ItemStatus::Done)];
                events.extend(self.context());
                events
            }
            "task_progress" | "task_notification" => self.helper(message).into_iter().collect(),
            _ => Vec::new(),
        }
    }

    /// A helper's progress, and once it's done its status and report. Its tool result says
    /// nothing useful: it points at a handback message instead.
    fn helper(&mut self, message: &Value) -> Option<AgentEvent> {
        let tool_id = str_at(message, "tool_use_id");
        let mut item = self.tools.get(tool_id)?.clone();
        let ItemKind::Tool(tool) = &mut item.kind else {
            return None;
        };
        let ToolKind::Agent { steps } = &mut tool.kind else {
            return None;
        };
        if let Some(uses) = message.pointer("/usage/tool_uses").and_then(Value::as_u64) {
            *steps = u32::try_from(uses).unwrap_or(u32::MAX);
        }
        if str_at(message, "subtype") == "task_notification" {
            let report = str_at(message, "/handback_report/text").trim();
            tool.report = (!report.is_empty()).then(|| report.to_string());
            item.status = if str_at(message, "status") == "completed" {
                ItemStatus::Done
            } else {
                ItemStatus::Failed
            };
            self.tools.remove(tool_id);
        } else {
            self.tools.insert(tool_id.to_string(), item.clone());
        }
        Some(AgentEvent::Item(item))
    }

    /// The tool calls a helper made, each tagged with the helper's item id.
    fn helper_calls(&mut self, message: &Value, parent: &str) -> Vec<AgentEvent> {
        message
            .pointer("/message/content")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter(|block| str_at(block, "type") == "tool_use")
            // How a helper hands its report back; the report shows on the helper itself.
            .filter(|block| str_at(block, "name") != HANDBACK)
            .filter_map(|block| {
                let input = block.get("input").cloned().unwrap_or(Value::Null);
                let ToolUse::Tool(mut tool) = tools::classify(str_at(block, "name"), &input) else {
                    return None;
                };
                tool.parent = Some(parent.to_string());
                let item = Item {
                    id: str_at(block, "id").to_string(),
                    status: ItemStatus::Running,
                    kind: ItemKind::Tool(tool),
                };
                self.tools.insert(item.id.clone(), item.clone());
                Some(AgentEvent::Item(item))
            })
            .collect()
    }

    fn compaction(&self, status: ItemStatus) -> AgentEvent {
        AgentEvent::Item(Item {
            id: format!("compaction-{}", self.compactions),
            status,
            kind: ItemKind::Compaction,
        })
    }

    fn stream(&mut self, event: &Value) -> Vec<AgentEvent> {
        match str_at(event, "type") {
            "message_start" => {
                self.message = event
                    .pointer("/message/id")
                    .and_then(Value::as_str)
                    .map(str::to_string);
                if let Some(model) = event.pointer("/message/model").and_then(Value::as_str) {
                    self.model = Some(model.to_string());
                }
                self.blocks.clear();
                self.used = event.pointer("/message/usage").map(prompt_tokens);
                self.context().into_iter().collect()
            }
            "content_block_start" => {
                let (Some(index), Some(message)) =
                    (event.get("index").and_then(Value::as_u64), &self.message)
                else {
                    return Vec::new();
                };
                let item = format!("{message}:{index}");
                let (kind, started) = match str_at(event, "/content_block/type") {
                    "text" => (
                        BlockKind::Text,
                        Some(ItemKind::AssistantMessage {
                            text: String::new(),
                        }),
                    ),
                    "thinking" => (
                        BlockKind::Thinking,
                        Some(ItemKind::Reasoning {
                            text: String::new(),
                        }),
                    ),
                    "tool_use" => (BlockKind::ToolUse, None),
                    _ => return Vec::new(),
                };
                self.blocks.insert(
                    index,
                    Block {
                        item: item.clone(),
                        kind,
                        settled: false,
                    },
                );
                started
                    .map(|kind| {
                        AgentEvent::Item(Item {
                            id: item,
                            status: ItemStatus::Running,
                            kind,
                        })
                    })
                    .into_iter()
                    .collect()
            }
            "content_block_delta" => {
                let Some(block) = event
                    .get("index")
                    .and_then(Value::as_u64)
                    .and_then(|index| self.blocks.get(&index))
                else {
                    return Vec::new();
                };
                let text = match str_at(event, "/delta/type") {
                    "text_delta" => str_at(event, "/delta/text"),
                    "thinking_delta" => str_at(event, "/delta/thinking"),
                    _ => "",
                };
                if text.is_empty() {
                    return Vec::new();
                }
                vec![AgentEvent::Delta {
                    item: block.item.clone(),
                    text: text.to_string(),
                }]
            }
            "message_delta" => {
                if let Some(usage) = event.get("usage") {
                    self.used = Some(prompt_tokens(usage));
                }
                Vec::new()
            }
            _ => Vec::new(),
        }
    }

    fn assistant(&mut self, message: &Value) -> Vec<AgentEvent> {
        let id = str_at(message, "/message/id").to_string();
        let model = str_at(message, "/message/model");
        let synthetic = model == "<synthetic>";
        // A message that wasn't streamed is the only place its model shows.
        if !synthetic && !model.is_empty() {
            self.model = Some(model.to_string());
        }
        let blocks = message
            .pointer("/message/content")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let mut events = Vec::new();
        for block in &blocks {
            match str_at(block, "type") {
                "text" => {
                    let text = str_at(block, "text").to_string();
                    let item = self.settle(&id, BlockKind::Text);
                    let kind = if synthetic {
                        ItemKind::Error { message: text }
                    } else {
                        ItemKind::AssistantMessage { text }
                    };
                    events.push(AgentEvent::Item(Item {
                        id: item,
                        status: ItemStatus::Done,
                        kind,
                    }));
                }
                "thinking" => {
                    let item = self.settle(&id, BlockKind::Thinking);
                    events.push(AgentEvent::Item(Item {
                        id: item,
                        status: ItemStatus::Done,
                        kind: ItemKind::Reasoning {
                            text: str_at(block, "thinking").to_string(),
                        },
                    }));
                }
                "tool_use" => {
                    self.settle(&id, BlockKind::ToolUse);
                    let tool_id = str_at(block, "id").to_string();
                    let input = block.get("input").cloned().unwrap_or(Value::Null);
                    let name = str_at(block, "name");
                    let item = match tools::classify(name, &input) {
                        ToolUse::Tool(tool) => Item {
                            id: tool_id.clone(),
                            status: ItemStatus::Running,
                            kind: ItemKind::Tool(tool),
                        },
                        ToolUse::Plan(steps) => Item {
                            id: tool_id.clone(),
                            status: ItemStatus::Done,
                            kind: ItemKind::Plan { steps },
                        },
                        ToolUse::PlanStep => {
                            let steps = match name {
                                "TaskCreate" => Some(self.plan.create(&tool_id, &input)),
                                "TaskUpdate" => self.plan.update(&input),
                                _ => None,
                            };
                            let Some(steps) = steps else { continue };
                            Item {
                                id: tool_id.clone(),
                                status: ItemStatus::Done,
                                kind: ItemKind::Plan { steps },
                            }
                        }
                        ToolUse::AsRequest => continue,
                    };
                    if item.status == ItemStatus::Running {
                        self.tools.insert(tool_id, item.clone());
                    }
                    events.push(AgentEvent::Item(item));
                }
                _ => {}
            }
        }
        events
    }

    /// The item id of the first unsettled streamed block of `kind` in `message`,
    /// or a fresh id when the block was not streamed.
    fn settle(&mut self, message: &str, kind: BlockKind) -> String {
        if self.message.as_deref() == Some(message)
            && let Some(block) = self
                .blocks
                .values_mut()
                .find(|block| block.kind == kind && !block.settled)
        {
            block.settled = true;
            return block.item.clone();
        }
        self.unstreamed += 1;
        format!("{message}:snapshot-{}", self.unstreamed)
    }

    fn tool_results(&mut self, message: &Value) -> Vec<AgentEvent> {
        // Plain-string user messages are Claude's own notes, such as a compaction summary.
        let Some(blocks) = message
            .pointer("/message/content")
            .and_then(Value::as_array)
        else {
            return Vec::new();
        };
        // What the tool returned in structured form; one per message, as Claude sends results.
        let structured = message.get("tool_use_result").unwrap_or(&Value::Null);
        for block in blocks
            .iter()
            .filter(|block| str_at(block, "type") == "tool_result")
        {
            self.plan.created(str_at(block, "tool_use_id"), structured);
        }
        blocks
            .iter()
            .filter(|block| str_at(block, "type") == "tool_result")
            .filter_map(|block| {
                let mut item = self.tools.remove(str_at(block, "tool_use_id"))?;
                let failed = block
                    .get("is_error")
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                item.status = if failed {
                    ItemStatus::Failed
                } else {
                    ItemStatus::Done
                };
                if let ItemKind::Tool(tool) = &mut item.kind {
                    let interrupted = results::fill(tool, &result_text(block), failed, structured);
                    if interrupted {
                        item.status = ItemStatus::Interrupted;
                    }
                }
                Some(AgentEvent::Item(item))
            })
            .collect()
    }

    fn result(&mut self, message: &Value) -> Vec<AgentEvent> {
        let model = self.model.clone().unwrap_or_default();
        let window = message
            .pointer("/modelUsage")
            .and_then(Value::as_object)
            .and_then(|usage| usage.get(&model).or_else(|| usage.values().next()))
            .and_then(|usage| usage.get("contextWindow"))
            .and_then(Value::as_u64);
        if window.is_some() {
            self.window = window;
        }
        let mut events: Vec<AgentEvent> = self.context().into_iter().collect();
        if let Some(total) = message.get("total_cost_usd").and_then(Value::as_f64)
            && total > self.session_cost
        {
            let micros = ((total - self.session_cost) * MICROS_PER_DOLLAR).round();
            self.session_cost = total;
            #[expect(
                clippy::cast_possible_truncation,
                clippy::cast_sign_loss,
                reason = "positive and far below u64::MAX"
            )]
            events.push(AgentEvent::Spent(micros as u64));
        }

        // Tools still open when the turn ends were cut off: they neither finished nor failed.
        for (_, mut item) in self.tools.drain() {
            item.status = ItemStatus::Interrupted;
            events.push(AgentEvent::Item(item));
        }
        events.extend(self.model.clone().map(AgentEvent::Model));
        let failed = str_at(message, "subtype") != "success"
            || message
                .get("is_error")
                .and_then(Value::as_bool)
                .unwrap_or(false);
        let lost = str_at(message, "startup_failure_reason") == "resume_target_not_found";
        if lost {
            events.push(AgentEvent::SessionLost);
        }
        let error = failed.then(|| {
            if lost {
                return LOST_SESSION.to_string();
            }
            let text = str_at(message, "result");
            if text.is_empty() {
                message.get("errors").and_then(Value::as_array).map_or_else(
                    || "The agent stopped with an error.".to_string(),
                    |errors| {
                        errors
                            .iter()
                            .filter_map(Value::as_str)
                            .collect::<Vec<_>>()
                            .join("\n")
                    },
                )
            } else {
                text.to_string()
            }
        });
        events.push(AgentEvent::TurnEnded {
            status: if failed {
                TurnStatus::Failed
            } else {
                TurnStatus::Completed
            },
            error,
        });
        events
    }

    fn control_request(message: &Value) -> Vec<Output> {
        if str_at(message, "/request/subtype") != "can_use_tool" {
            return Vec::new();
        }
        let id = str_at(message, "request_id").to_string();
        let tool = str_at(message, "/request/tool_name").to_string();
        let input = message
            .pointer("/request/input")
            .cloned()
            .unwrap_or(Value::Null);
        let kind = match tool.as_str() {
            "AskUserQuestion" => RequestKind::Question {
                questions: tools::questions(&input),
            },
            "ExitPlanMode" => RequestKind::PlanReview {
                markdown: str_at(&input, "plan").to_string(),
            },
            _ => {
                let (tool_kind, summary, detail) = tools::approval(&tool, &input);
                RequestKind::Approval {
                    tool: tool_kind,
                    summary,
                    detail,
                }
            }
        };
        let item = Item {
            id: format!("request-{id}"),
            status: ItemStatus::Running,
            kind: ItemKind::Request(AgentRequest {
                id: id.clone(),
                kind,
                answer: None,
            }),
        };
        let suggestions = message
            .pointer("/request/permission_suggestions")
            .cloned()
            .unwrap_or(Value::Null);
        vec![
            Output::Pending(PendingRequest {
                id,
                tool,
                input,
                suggestions,
            }),
            Output::Event(AgentEvent::Item(item)),
        ]
    }

    fn context(&self) -> Option<AgentEvent> {
        Some(AgentEvent::Context(ContextUsage {
            used: self.used?,
            window: self.window?,
        }))
    }
}

/// The tokens a request sent: everything in the context window at that point.
fn prompt_tokens(usage: &Value) -> u64 {
    [
        "input_tokens",
        "cache_read_input_tokens",
        "cache_creation_input_tokens",
    ]
    .iter()
    .filter_map(|key| usage.get(key).and_then(Value::as_u64))
    .sum()
}

/// A string field, by key or by JSON pointer; empty when absent.
/// A tool result's text, which Claude sends as a string or as a list of text blocks.
fn result_text(block: &Value) -> String {
    match block.get("content") {
        Some(Value::String(text)) => text.clone(),
        Some(Value::Array(parts)) => parts
            .iter()
            .filter_map(|part| part.get("text").and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}

fn str_at<'a>(value: &'a Value, path: &str) -> &'a str {
    let field = if path.starts_with('/') {
        value.pointer(path)
    } else {
        value.get(path)
    };
    field.and_then(Value::as_str).unwrap_or_default()
}

/// Claude's current models from its `initialize` answer: the aliases, such as `opus`, which
/// follow each new version. The pinned versions it also lists are older, and "default" is what a
/// thread without a model gets anyway.
pub(super) fn models(list: &Value) -> Vec<ProviderModel> {
    list.as_array()
        .into_iter()
        .flatten()
        .filter(|model| {
            model["value"]
                .as_str()
                .is_some_and(|id| id != "default" && !id.contains('-'))
        })
        .filter_map(|model| {
            let id = model["value"].as_str()?;
            let efforts: Vec<Effort> = model["supportedEffortLevels"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|effort| effort.as_str()?.parse().ok())
                .collect();
            Some(ProviderModel {
                id: id.to_owned(),
                name: model["displayName"].as_str().unwrap_or(id).to_owned(),
                description: model["description"].as_str().map(str::to_owned),
                default_effort: None,
                efforts,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use ferro_protocol::{StepStatus, Tool};

    use super::*;

    const RECORDING: &str = include_str!("../../tests/fixtures/claude-approval-compact.jsonl");
    const HELPER_RECORDING: &str = include_str!("../../tests/fixtures/claude-helper.jsonl");
    const PLAN_RECORDING: &str = include_str!("../../tests/fixtures/claude-task-plan.jsonl");

    /// Replays a recorded session the way ferrod applies it to a turn's items.
    fn replay() -> (Vec<Item>, Vec<AgentEvent>, Vec<PendingRequest>) {
        let mut parser = Parser::default();
        let mut items: Vec<Item> = Vec::new();
        let mut events = Vec::new();
        let mut pending = Vec::new();
        for line in RECORDING.lines() {
            for output in parser.line(line) {
                match output {
                    Output::Pending(request) => pending.push(request),
                    Output::Event(AgentEvent::Item(item)) => {
                        match items.iter_mut().find(|existing| existing.id == item.id) {
                            Some(existing) => *existing = item,
                            None => items.push(item),
                        }
                    }
                    Output::Event(AgentEvent::Delta { item, text }) => {
                        if let Some(ItemKind::AssistantMessage { text: whole }) = items
                            .iter_mut()
                            .find(|existing| existing.id == item)
                            .map(|item| &mut item.kind)
                        {
                            whole.push_str(&text);
                        }
                    }
                    Output::Event(event) => events.push(event),
                    Output::Echo(_) => {}
                }
            }
        }
        (items, events, pending)
    }

    #[test]
    fn a_helpers_own_commands_nest_under_it_with_their_output() {
        let mut parser = Parser::default();
        let mut steps: Vec<Item> = Vec::new();
        for output in HELPER_RECORDING.lines().flat_map(|line| parser.line(line)) {
            if let Output::Event(AgentEvent::Item(item)) = output
                && matches!(&item.kind, ItemKind::Tool(tool) if tool.parent.is_some())
            {
                steps.retain(|step| step.id != item.id);
                steps.push(item);
            }
        }
        let summary: Vec<(ToolKind, ItemStatus, bool)> = steps
            .iter()
            .filter_map(|step| match &step.kind {
                ItemKind::Tool(tool) => Some((tool.kind, step.status, tool.output.is_some())),
                _ => None,
            })
            .collect();
        assert_eq!(
            summary,
            [
                (ToolKind::Command, ItemStatus::Done, true),
                (ToolKind::Command, ItemStatus::Done, true),
            ]
        );
    }

    #[test]
    fn a_helper_shows_its_steps_and_report() {
        let mut parser = Parser::default();
        let helpers: Vec<(u32, ItemStatus, Option<String>)> = HELPER_RECORDING
            .lines()
            .flat_map(|line| parser.line(line))
            .filter_map(|output| match output {
                Output::Event(AgentEvent::Item(Item {
                    kind: ItemKind::Tool(tool),
                    status,
                    ..
                })) => match *tool {
                    Tool {
                        kind: ToolKind::Agent { steps },
                        report,
                        ..
                    } => Some((steps, status, report)),
                    _ => None,
                },
                _ => None,
            })
            .collect();
        let progress: Vec<(u32, ItemStatus)> = helpers
            .iter()
            .map(|(steps, status, _)| (*steps, *status))
            .collect();
        assert_eq!(
            progress,
            [
                (0, ItemStatus::Running),
                (1, ItemStatus::Running),
                (2, ItemStatus::Running),
                (2, ItemStatus::Running),
                (2, ItemStatus::Done),
            ]
        );
        let report = helpers.last().and_then(|(_, _, report)| report.as_deref());
        assert!(
            report.is_some_and(|report| report.starts_with("Found 8 Python files")),
            "the report is the helper's handback, got {report:?}"
        );
    }

    #[test]
    fn each_turn_reports_what_it_added_to_the_session_cost() {
        let result = |total: &str| {
            format!(
                r#"{{"type":"result","subtype":"success","is_error":false,"total_cost_usd":{total}}}"#
            )
        };
        let mut parser = Parser::default();
        let spent: Vec<u64> = ["0.0025", "0.0040", "0.0040"]
            .into_iter()
            .flat_map(|total| parser.line(&result(total)))
            .filter_map(|output| match output {
                Output::Event(AgentEvent::Spent(micros)) => Some(micros),
                _ => None,
            })
            .collect();
        assert_eq!(spent, [2500, 1500]);
    }

    #[test]
    fn a_resumed_session_claude_no_longer_has_is_reported_as_lost() {
        let line = r#"{"type":"result","subtype":"error_during_execution","is_error":true,"num_turns":0,"session_id":"s-1","errors":["No conversation found with session ID: s-1"],"startup_failure_reason":"resume_target_not_found"}"#;
        let events: Vec<_> = Parser::default()
            .line(line)
            .into_iter()
            .filter_map(|output| match output {
                Output::Event(event) => Some(event),
                Output::Pending(_) | Output::Echo(_) => None,
            })
            .collect();
        assert_eq!(
            events,
            [
                AgentEvent::SessionLost,
                AgentEvent::TurnEnded {
                    status: TurnStatus::Failed,
                    error: Some(LOST_SESSION.into()),
                },
            ]
        );
    }

    #[test]
    fn a_recorded_session_becomes_a_turn() {
        let (items, events, pending) = replay();

        let request = pending.first().expect("the write asked for permission");
        assert_eq!(request.tool, "Write");
        assert_eq!(request.input["file_path"], "/work/app/e.txt");

        let kinds: Vec<_> = items.iter().map(|item| (&item.kind, item.status)).collect();
        let edit = kinds
            .iter()
            .find_map(|(kind, status)| match kind {
                ItemKind::Tool(tool) if matches!(tool.kind, ToolKind::Edit { .. }) => {
                    Some((tool, *status))
                }
                _ => None,
            })
            .expect("the write shows as an edit");
        assert_eq!(edit.0.target, "/work/app/e.txt");
        assert_eq!(edit.1, ItemStatus::Done);
        assert!(kinds.iter().any(|(kind, _)| matches!(
            kind,
            ItemKind::Request(AgentRequest { kind: RequestKind::Approval { detail: Some(path), .. }, .. })
                if path == "/work/app/e.txt"
        )));
        assert!(kinds.iter().any(|(kind, _)| matches!(
            kind,
            ItemKind::AssistantMessage { text } if text.trim() == "done"
        )));
        assert!(
            kinds
                .iter()
                .any(|(kind, status)| matches!(kind, ItemKind::Compaction)
                    && *status == ItemStatus::Done)
        );

        let ended: Vec<_> = events
            .iter()
            .filter(|event| matches!(event, AgentEvent::TurnEnded { .. }))
            .collect();
        assert_eq!(
            ended,
            [
                &AgentEvent::TurnEnded {
                    status: TurnStatus::Completed,
                    error: None
                },
                &AgentEvent::TurnEnded {
                    status: TurnStatus::Completed,
                    error: None
                },
            ]
        );
    }

    #[test]
    fn context_follows_the_latest_request_and_resets_on_compaction() {
        let (_, events, _) = replay();
        let usage: Vec<_> = events
            .iter()
            .filter_map(|event| match event {
                AgentEvent::Context(usage) => Some(*usage),
                _ => None,
            })
            .collect();
        // The window is only known from the first result; then compaction drops usage.
        assert_eq!(
            usage,
            [
                ContextUsage {
                    used: 37_685,
                    window: 1_000_000
                },
                ContextUsage {
                    used: 12_830,
                    window: 1_000_000
                },
                ContextUsage {
                    used: 12_830,
                    window: 1_000_000
                },
            ]
        );
    }

    #[test]
    fn task_tools_show_as_the_whole_plan_each_time_it_changes() {
        let mut parser = Parser::default();
        let plans: Vec<Vec<(String, StepStatus)>> = PLAN_RECORDING
            .lines()
            .flat_map(|line| parser.line(line))
            .filter_map(|output| match output {
                Output::Event(AgentEvent::Item(Item {
                    kind: ItemKind::Plan { steps },
                    ..
                })) => Some(
                    steps
                        .into_iter()
                        .map(|step| (step.text, step.status))
                        .collect(),
                ),
                _ => None,
            })
            .collect();
        let step = |text: &str, status| (text.to_string(), status);
        assert_eq!(
            plans,
            [
                vec![step("Write hello", StepStatus::Pending)],
                vec![
                    step("Write hello", StepStatus::Pending),
                    step("Test hello", StepStatus::Pending)
                ],
                vec![
                    step("Write hello", StepStatus::Active),
                    step("Test hello", StepStatus::Pending)
                ],
                vec![
                    step("Write hello", StepStatus::Done),
                    step("Test hello", StepStatus::Pending)
                ],
            ]
        );
    }
}
