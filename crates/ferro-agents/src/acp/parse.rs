use std::collections::HashMap;

use ferro_protocol::{
    AgentRequest, ContextUsage, Item, ItemKind, ItemStatus, PlanStep, RequestKind, StepStatus,
    Tool, ToolKind, TurnStatus,
};
use serde_json::Value;

use crate::AgentEvent;

/// The id of the one plan item a turn keeps, updated in place.
const PLAN_ITEM: &str = "plan";

/// What one message from the agent means.
#[derive(Debug, PartialEq)]
pub(super) enum Output {
    Event(AgentEvent),
    /// A permission request the agent waits on until the user answers it.
    Pending(PendingRequest),
    /// A request Ferro has no way to answer.
    Unsupported(Value),
}

#[derive(Debug, Clone, PartialEq)]
pub(super) struct PendingRequest {
    /// Ferro's id for the request, as the thread shows it.
    pub id: String,
    /// The JSON-RPC id the agent expects the answer under.
    pub rpc_id: Value,
    /// The agent's option ids, by what choosing them means.
    pub options: HashMap<OptionKind, String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(super) enum OptionKind {
    AllowOnce,
    AllowAlways,
    RejectOnce,
}

/// Turns the agent's `session/update` notifications and requests into agent events. ACP streams
/// message text without ids, so each run of text between tool calls becomes one message item.
#[derive(Default)]
pub(super) struct Parser {
    items_made: u64,
    message: Option<Open>,
    thought: Option<Open>,
    tools: HashMap<String, Item>,
}

/// A message or thought still being streamed.
struct Open {
    id: String,
    text: String,
}

impl Parser {
    pub(super) fn message(&mut self, message: &Value) -> Vec<Output> {
        let params = &message["params"];
        match message["method"].as_str() {
            Some("session/update") => self
                .update(&params["update"])
                .into_iter()
                .map(Output::Event)
                .collect(),
            Some("session/request_permission") => self.permission(message["id"].clone(), params),
            Some(_) if !message["id"].is_null() => vec![Output::Unsupported(message["id"].clone())],
            _ => Vec::new(),
        }
    }

    /// The turn's end, from the response to `session/prompt`.
    pub(super) fn turn_ended(&mut self, result: &Value, error: Option<String>) -> Vec<AgentEvent> {
        let mut events = self.close_text();
        for (_, mut tool) in self.tools.drain() {
            if tool.status == ItemStatus::Running {
                tool.status = ItemStatus::Failed;
                events.push(AgentEvent::Item(tool));
            }
        }
        let (status, error) = match (result["stopReason"].as_str(), error) {
            (_, Some(error)) => (TurnStatus::Failed, Some(error)),
            (Some("end_turn"), None) => (TurnStatus::Completed, None),
            (Some("cancelled"), None) => (TurnStatus::Interrupted, None),
            (Some("max_tokens"), None) => (
                TurnStatus::Failed,
                Some("The answer ran past the model's output limit.".to_owned()),
            ),
            (Some("refusal"), None) => (
                TurnStatus::Failed,
                Some("The model declined to go on.".to_owned()),
            ),
            (_, None) => (
                TurnStatus::Failed,
                Some("The agent stopped before finishing.".to_owned()),
            ),
        };
        events.push(AgentEvent::TurnEnded { status, error });
        events
    }

    fn update(&mut self, update: &Value) -> Vec<AgentEvent> {
        let text = || update["content"]["text"].as_str().unwrap_or_default();
        match update["sessionUpdate"].as_str() {
            Some("agent_message_chunk") => {
                let mut events = self.close_thought();
                events.extend(self.append(Stream::Message, text()));
                events
            }
            Some("agent_thought_chunk") => self.append(Stream::Thought, text()),
            Some("tool_call" | "tool_call_update") => {
                let mut events = self.close_text();
                events.extend(self.tool(update).map(AgentEvent::Item));
                events
            }
            Some("plan") => vec![AgentEvent::Item(Item {
                id: PLAN_ITEM.to_owned(),
                status: ItemStatus::Running,
                kind: ItemKind::Plan {
                    steps: plan(&update["entries"]),
                },
            })],
            Some("usage_update") => match (update["used"].as_u64(), update["size"].as_u64()) {
                (Some(used), Some(window)) => {
                    vec![AgentEvent::Context(ContextUsage { used, window })]
                }
                _ => Vec::new(),
            },
            _ => Vec::new(),
        }
    }

    fn append(&mut self, stream: Stream, text: &str) -> Vec<AgentEvent> {
        if text.is_empty() {
            return Vec::new();
        }
        let mut events = Vec::new();
        let slot = match stream {
            Stream::Message => &mut self.message,
            Stream::Thought => &mut self.thought,
        };
        if slot.is_none() {
            self.items_made += 1;
            let id = format!("{}-{}", stream.prefix(), self.items_made);
            events.push(AgentEvent::Item(Item {
                id: id.clone(),
                status: ItemStatus::Running,
                kind: stream.kind(String::new()),
            }));
            *slot = Some(Open {
                id,
                text: String::new(),
            });
        }
        let open = slot.as_mut().expect("opened above");
        open.text.push_str(text);
        events.push(match stream {
            Stream::Message => AgentEvent::Delta {
                item: open.id.clone(),
                text: text.to_owned(),
            },
            // Thoughts show folded, so the whole text each time is cheap enough.
            Stream::Thought => AgentEvent::Item(Item {
                id: open.id.clone(),
                status: ItemStatus::Running,
                kind: stream.kind(open.text.clone()),
            }),
        });
        events
    }

    fn close_thought(&mut self) -> Vec<AgentEvent> {
        self.thought
            .take()
            .map(|open| AgentEvent::Item(done(open, Stream::Thought)))
            .into_iter()
            .collect()
    }

    fn close_text(&mut self) -> Vec<AgentEvent> {
        let mut events = self.close_thought();
        events.extend(
            self.message
                .take()
                .map(|open| AgentEvent::Item(done(open, Stream::Message))),
        );
        events
    }

    /// Merges a tool call or its update into the tool's item.
    fn tool(&mut self, update: &Value) -> Option<Item> {
        let id = update["toolCallId"].as_str()?.to_owned();
        let status = match update["status"].as_str() {
            Some("completed") => ItemStatus::Done,
            Some("failed") => ItemStatus::Failed,
            _ => ItemStatus::Running,
        };
        let item = Item {
            id: id.clone(),
            status,
            kind: ItemKind::Tool(tool(update)),
        };
        self.tools.insert(id, item.clone());
        Some(item)
    }

    fn permission(&mut self, rpc_id: Value, params: &Value) -> Vec<Output> {
        let call = &params["toolCall"];
        let tool = tool(call);
        let id = format!(
            "request-{}",
            rpc_id
                .as_str()
                .map_or_else(|| rpc_id.to_string(), str::to_owned)
        );
        let options = params["options"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|option| {
                let kind = match option["kind"].as_str()? {
                    "allow_once" => OptionKind::AllowOnce,
                    "allow_always" => OptionKind::AllowAlways,
                    "reject_once" => OptionKind::RejectOnce,
                    _ => return None,
                };
                Some((kind, option["optionId"].as_str()?.to_owned()))
            })
            .collect();
        let summary = call["title"]
            .as_str()
            .filter(|title| !title.is_empty())
            .map_or_else(|| "Use a tool".to_owned(), str::to_owned);
        let item = Item {
            id: id.clone(),
            status: ItemStatus::Running,
            kind: ItemKind::Request(AgentRequest {
                id: id.clone(),
                kind: RequestKind::Approval {
                    tool: tool.kind,
                    summary,
                    detail: (!tool.target.is_empty()).then_some(tool.target),
                },
                answer: None,
            }),
        };
        let mut events = self.close_text();
        events.push(AgentEvent::Item(item));
        let mut outputs = vec![Output::Pending(PendingRequest {
            id,
            rpc_id,
            options,
        })];
        outputs.extend(events.into_iter().map(Output::Event));
        outputs
    }
}

#[derive(Clone, Copy)]
enum Stream {
    Message,
    Thought,
}

impl Stream {
    const fn prefix(self) -> &'static str {
        match self {
            Self::Message => "message",
            Self::Thought => "thought",
        }
    }

    const fn kind(self, text: String) -> ItemKind {
        match self {
            Self::Message => ItemKind::AssistantMessage { text },
            Self::Thought => ItemKind::Reasoning { text },
        }
    }
}

fn done(open: Open, stream: Stream) -> Item {
    Item {
        id: open.id,
        status: ItemStatus::Done,
        kind: stream.kind(open.text),
    }
}

/// ACP's tool call in Ferro's terms: its kind, and the command or path it acts on.
fn tool(call: &Value) -> Tool {
    let title = call["title"].as_str().unwrap_or_default().to_owned();
    let path = call["locations"][0]["path"].as_str().map(str::to_owned);
    let command = call["rawInput"]["command"]
        .as_str()
        .or_else(|| call["rawInput"]["CommandLine"].as_str())
        .map(str::to_owned);
    let (kind, target) = match call["kind"].as_str() {
        Some("read") => (ToolKind::Read, path.unwrap_or(title)),
        Some("edit" | "delete" | "move") => {
            let (added, removed) = diff_lines(&call["content"]);
            (ToolKind::Edit { added, removed }, path.unwrap_or(title))
        }
        Some("search") => (ToolKind::Search, title),
        Some("execute") => (ToolKind::Command, command.unwrap_or(title)),
        Some("fetch") => (ToolKind::Web, title),
        _ => (ToolKind::Other, title),
    };
    Tool {
        kind,
        target,
        report: None,
    }
}

/// Lines added and removed across a tool call's diff content.
fn diff_lines(content: &Value) -> (u32, u32) {
    let count = |text: &Value| {
        text.as_str().map_or(0, |text| {
            u32::try_from(text.lines().count()).unwrap_or(u32::MAX)
        })
    };
    content
        .as_array()
        .into_iter()
        .flatten()
        .filter(|part| part["type"] == "diff")
        .fold((0, 0), |(added, removed), diff| {
            let old = count(&diff["oldText"]);
            let new = count(&diff["newText"]);
            (
                added + new.saturating_sub(old),
                removed + old.saturating_sub(new),
            )
        })
}

fn plan(entries: &Value) -> Vec<PlanStep> {
    entries
        .as_array()
        .into_iter()
        .flatten()
        .map(|entry| PlanStep {
            text: entry["content"].as_str().unwrap_or_default().to_owned(),
            status: match entry["status"].as_str() {
                Some("completed") => StepStatus::Done,
                Some("in_progress") => StepStatus::Active,
                _ => StepStatus::Pending,
            },
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    const RECORDING: &str = include_str!("../../tests/fixtures/antigravity-approval.jsonl");

    /// Replays a recorded session the way ferrod applies it to a turn's items.
    fn replay() -> (Vec<Item>, Vec<AgentEvent>, Vec<PendingRequest>) {
        let mut parser = Parser::default();
        let mut items: Vec<Item> = Vec::new();
        let mut events = Vec::new();
        let mut pending = Vec::new();
        let mut apply = |event: AgentEvent, items: &mut Vec<Item>| match event {
            AgentEvent::Item(item) => {
                match items.iter_mut().find(|existing| existing.id == item.id) {
                    Some(existing) => *existing = item,
                    None => items.push(item),
                }
            }
            AgentEvent::Delta { item, text } => {
                if let Some(ItemKind::AssistantMessage { text: whole }) = items
                    .iter_mut()
                    .find(|existing| existing.id == item)
                    .map(|item| &mut item.kind)
                {
                    whole.push_str(&text);
                }
            }
            event => events.push(event),
        };
        for line in RECORDING.lines() {
            let message: Value = serde_json::from_str(line).expect("the fixture is JSON lines");
            if message["method"].is_null() {
                if message["result"]["stopReason"].is_string() {
                    for event in parser.turn_ended(&message["result"], None) {
                        apply(event, &mut items);
                    }
                }
                continue;
            }
            for output in parser.message(&message) {
                match output {
                    Output::Event(event) => apply(event, &mut items),
                    Output::Pending(request) => pending.push(request),
                    Output::Unsupported(id) => panic!("unexpected request {id}"),
                }
            }
        }
        (items, events, pending)
    }

    #[test]
    fn a_recorded_session_becomes_a_turn() {
        let (items, events, pending) = replay();

        assert_eq!(pending.len(), 2);
        assert_eq!(pending[0].id, "request-1");
        assert_eq!(pending[0].options[&OptionKind::AllowOnce], "allow");
        assert_eq!(pending[0].options[&OptionKind::RejectOnce], "deny");

        let tools: Vec<_> = items
            .iter()
            .filter_map(|item| match &item.kind {
                ItemKind::Tool(tool) => Some((tool.clone(), item.status)),
                _ => None,
            })
            .collect();
        assert_eq!(
            tools,
            [
                (
                    Tool {
                        kind: ToolKind::Edit {
                            added: 1,
                            removed: 0
                        },
                        target: "/work/hello.txt".into(),
                        report: None,
                    },
                    ItemStatus::Done,
                ),
                (
                    Tool {
                        kind: ToolKind::Command,
                        target: "ls".into(),
                        report: None,
                    },
                    ItemStatus::Done,
                ),
            ]
        );
        let answer = items
            .iter()
            .find_map(|item| match (&item.kind, item.status) {
                (ItemKind::AssistantMessage { text }, ItemStatus::Done) => Some(text.as_str()),
                _ => None,
            });
        assert_eq!(
            answer,
            Some(
                "Created [hello.txt](file:///work/hello.txt) containing `hi`.\n\nOutput of `ls`:\n```\nhello.txt\n```"
            )
        );
        assert_eq!(
            events.last(),
            Some(&AgentEvent::TurnEnded {
                status: TurnStatus::Completed,
                error: None,
            })
        );
        assert!(events.contains(&AgentEvent::Context(ContextUsage {
            used: 13_878,
            window: 1_048_576,
        })));
    }

    #[test]
    fn a_cancelled_prompt_ends_interrupted_and_fails_open_tools() {
        let mut parser = Parser::default();
        parser.message(&json!({
            "method": "session/update",
            "params": { "update": { "sessionUpdate": "tool_call", "toolCallId": "t1", "status": "in_progress", "kind": "execute", "title": "sleep 9" } }
        }));
        let events = parser.turn_ended(&json!({ "stopReason": "cancelled" }), None);
        assert_eq!(
            events,
            [
                AgentEvent::Item(Item {
                    id: "t1".into(),
                    status: ItemStatus::Failed,
                    kind: ItemKind::Tool(Tool {
                        kind: ToolKind::Command,
                        target: "sleep 9".into(),
                        report: None,
                    }),
                }),
                AgentEvent::TurnEnded {
                    status: TurnStatus::Interrupted,
                    error: None,
                },
            ]
        );
    }
}
