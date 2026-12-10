use std::collections::HashMap;

use serde_json::Value;

use ferro_protocol::{
    AgentRequest, ContextUsage, Item, ItemKind, ItemStatus, Question, QuestionOption, RequestKind,
    ToolKind, TurnStatus,
};

use super::items::{self, unwrap_shell};
use crate::AgentEvent;

/// The id of the one plan item a turn keeps, updated in place.
const PLAN_ITEM: &str = "plan";

/// What one message from Codex means.
#[derive(Debug, PartialEq)]
pub(super) enum Output {
    Event(AgentEvent),
    /// Codex started a turn; interrupting needs its id.
    TurnStarted(String),
    /// A request Codex waits on until the user answers it.
    Pending(PendingRequest),
    /// A request Ferro has no way to answer; it's declined so the turn goes on.
    Unsupported(Value),
}

#[derive(Clone, Debug, PartialEq)]
pub(super) struct PendingRequest {
    /// Ferro's id for the request, as the thread shows it.
    pub id: String,
    /// The JSON-RPC id Codex expects the answer under.
    pub rpc_id: Value,
    pub kind: PendingKind,
}

#[derive(Clone, Debug, PartialEq)]
pub(super) enum PendingKind {
    /// Answered with a `decision`.
    Approval,
    /// Answered with each question's chosen labels, by question id.
    Questions(Vec<String>),
}

/// Turns Codex's notifications and server requests into agent events.
#[derive(Default)]
pub(super) struct Parser {
    /// File changes seen so far, by item id, so their approval can name the files.
    file_changes: HashMap<String, String>,
}

impl Parser {
    pub(super) fn message(&mut self, message: &Value) -> Vec<Output> {
        let Some(method) = message["method"].as_str() else {
            return Vec::new();
        };
        let params = &message["params"];
        if !message["id"].is_null() {
            return self.request(method, message["id"].clone(), params);
        }
        let event = |event| vec![Output::Event(event)];
        match method {
            "turn/started" => params["turn"]["id"]
                .as_str()
                .map_or_else(Vec::new, |id| vec![Output::TurnStarted(id.to_string())]),
            "item/started" | "item/completed" => {
                let finished = method == "item/completed";
                let Some(item) = items::item(&params["item"], finished) else {
                    return Vec::new();
                };
                if let ItemKind::Tool(tool) = &item.kind
                    && matches!(tool.kind, ToolKind::Edit { .. })
                {
                    self.file_changes
                        .insert(item.id.clone(), tool.target.clone());
                }
                event(AgentEvent::Item(item))
            }
            "item/agentMessage/delta"
            | "item/plan/delta"
            | "item/reasoning/summaryTextDelta"
            | "item/reasoning/textDelta" => {
                match (params["itemId"].as_str(), params["delta"].as_str()) {
                    (Some(item), Some(text)) => event(AgentEvent::Delta {
                        item: item.to_string(),
                        text: text.to_string(),
                    }),
                    _ => Vec::new(),
                }
            }
            "turn/plan/updated" => event(AgentEvent::Item(Item {
                id: PLAN_ITEM.into(),
                status: ItemStatus::Running,
                kind: ItemKind::Plan {
                    steps: items::plan(&params["plan"]),
                },
            })),
            "thread/tokenUsage/updated" => {
                let usage = &params["tokenUsage"];
                match (
                    usage["last"]["totalTokens"].as_u64(),
                    usage["modelContextWindow"].as_u64(),
                ) {
                    (Some(used), Some(window)) => {
                        event(AgentEvent::Context(ContextUsage { used, window }))
                    }
                    _ => Vec::new(),
                }
            }
            "turn/completed" => {
                let turn = &params["turn"];
                let status = match turn["status"].as_str() {
                    Some("interrupted") => TurnStatus::Interrupted,
                    Some("failed") => TurnStatus::Failed,
                    _ => TurnStatus::Completed,
                };
                let error = turn["error"]["message"].as_str().map(str::to_string);
                event(AgentEvent::TurnEnded { status, error })
            }
            _ => Vec::new(),
        }
    }

    fn request(&self, method: &str, rpc_id: Value, params: &Value) -> Vec<Output> {
        let id = format!("request-{rpc_id}");
        let text = |key: &str| params[key].as_str().map(str::to_string);
        let (kind, pending) = match method {
            "item/commandExecution/requestApproval" => (
                RequestKind::Approval {
                    tool: ToolKind::Command,
                    summary: text("reason").unwrap_or_else(|| "Run a command".into()),
                    detail: text("command").map(|command| unwrap_shell(&command).to_string()),
                },
                PendingKind::Approval,
            ),
            "item/fileChange/requestApproval" => (
                RequestKind::Approval {
                    tool: ToolKind::Edit {
                        added: 0,
                        removed: 0,
                    },
                    summary: text("reason").unwrap_or_else(|| "Edit files".into()),
                    detail: params["itemId"]
                        .as_str()
                        .and_then(|item| self.file_changes.get(item))
                        .cloned(),
                },
                PendingKind::Approval,
            ),
            "item/tool/requestUserInput" => {
                let asked = params["questions"].as_array().cloned().unwrap_or_default();
                let ids = asked
                    .iter()
                    .map(|question| question["id"].as_str().unwrap_or_default().to_string())
                    .collect();
                (
                    RequestKind::Question {
                        questions: asked.iter().map(question).collect(),
                    },
                    PendingKind::Questions(ids),
                )
            }
            _ => return vec![Output::Unsupported(rpc_id)],
        };
        let item = Item {
            id: id.clone(),
            status: ItemStatus::Running,
            kind: ItemKind::Request(AgentRequest {
                id: id.clone(),
                kind,
                answer: None,
            }),
        };
        vec![
            Output::Pending(PendingRequest {
                id,
                rpc_id,
                kind: pending,
            }),
            Output::Event(AgentEvent::Item(item)),
        ]
    }
}

fn question(value: &Value) -> Question {
    Question {
        prompt: value["question"].as_str().unwrap_or_default().to_string(),
        header: value["header"].as_str().map(str::to_string),
        options: value["options"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|option| QuestionOption {
                label: option["label"].as_str().unwrap_or_default().to_string(),
                description: option["description"].as_str().map(str::to_string),
                preview: None,
            })
            .collect(),
        multiple: false,
    }
}

#[cfg(test)]
mod tests {
    use ferro_protocol::Tool;

    use super::*;

    const RECORDING: &str = include_str!("../../tests/fixtures/codex-approval-compact.jsonl");

    struct Replay {
        items: Vec<Item>,
        events: Vec<AgentEvent>,
        pending: Vec<PendingRequest>,
        turns_started: Vec<String>,
    }

    /// Replays a recorded session the way ferrod applies it to a turn's items.
    fn replay() -> Replay {
        let mut parser = Parser::default();
        let mut replay = Replay {
            items: Vec::new(),
            events: Vec::new(),
            pending: Vec::new(),
            turns_started: Vec::new(),
        };
        for line in RECORDING.lines() {
            let message: Value = serde_json::from_str(line).expect("the fixture is JSON lines");
            for output in parser.message(&message) {
                match output {
                    Output::Pending(request) => replay.pending.push(request),
                    Output::TurnStarted(id) => replay.turns_started.push(id),
                    Output::Event(AgentEvent::Item(item)) => {
                        match replay
                            .items
                            .iter_mut()
                            .find(|existing| existing.id == item.id)
                        {
                            Some(existing) => *existing = item,
                            None => replay.items.push(item),
                        }
                    }
                    Output::Event(AgentEvent::Delta { item, text }) => {
                        if let Some(ItemKind::AssistantMessage { text: whole }) = replay
                            .items
                            .iter_mut()
                            .find(|existing| existing.id == item)
                            .map(|item| &mut item.kind)
                        {
                            whole.push_str(&text);
                        }
                    }
                    Output::Event(event) => replay.events.push(event),
                    Output::Unsupported(id) => panic!("unexpected request {id}"),
                }
            }
        }
        replay
    }

    #[test]
    fn a_recorded_session_becomes_a_turn() {
        let replay = replay();

        assert_eq!(
            replay.pending,
            [PendingRequest {
                id: "request-0".into(),
                rpc_id: Value::from(0),
                kind: PendingKind::Approval,
            }]
        );
        assert_eq!(replay.turns_started, ["id-2", "id-7"]);

        let items: Vec<_> = replay
            .items
            .iter()
            .map(|item| (&item.kind, item.status))
            .collect();
        assert!(items.iter().any(|(kind, _)| matches!(
            kind,
            ItemKind::AssistantMessage { text } if text == "I’m creating `c.txt` with the requested contents now."
        )));
        assert!(items.iter().any(|(kind, status)| matches!(
            kind,
            ItemKind::Tool(Tool { kind: ToolKind::Command, target, .. }) if target == "printf 'yo' > c.txt"
        ) && *status == ItemStatus::Done));
        assert!(items.iter().any(|(kind, _)| matches!(
            kind,
            ItemKind::Request(AgentRequest { kind: RequestKind::Approval { detail: Some(command), .. }, .. })
                if command == "printf 'yo' > c.txt"
        )));
        assert!(items.iter().any(|(kind, _)| matches!(
            kind,
            ItemKind::AssistantMessage { text } if text == "done"
        )));
        assert!(
            items
                .iter()
                .any(|(kind, status)| matches!(kind, ItemKind::Compaction)
                    && *status == ItemStatus::Done)
        );

        let ended: Vec<_> = replay
            .events
            .iter()
            .filter(|event| matches!(event, AgentEvent::TurnEnded { .. }))
            .collect();
        let completed = AgentEvent::TurnEnded {
            status: TurnStatus::Completed,
            error: None,
        };
        assert_eq!(ended, [&completed, &completed]);
    }

    #[test]
    fn context_follows_the_last_request_not_the_thread_total() {
        let usage: Vec<_> = replay()
            .events
            .into_iter()
            .filter_map(|event| match event {
                AgentEvent::Context(usage) => Some(usage.used),
                _ => None,
            })
            .collect();
        assert_eq!(usage, [15_210, 15_239, 18_723]);
    }

    #[test]
    fn a_failed_turn_carries_its_error() {
        let message = serde_json::json!({
            "method": "turn/completed",
            "params": { "turn": { "status": "failed", "error": { "message": "usage limit reached" } } }
        });
        assert_eq!(
            Parser::default().message(&message),
            [Output::Event(AgentEvent::TurnEnded {
                status: TurnStatus::Failed,
                error: Some("usage limit reached".into()),
            })]
        );
    }
}
