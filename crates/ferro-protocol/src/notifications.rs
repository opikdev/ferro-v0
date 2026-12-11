use serde_json::Value;

use crate::typescript::Binding;
use crate::{
    BudgetWarned, CloneProgress, ItemDelta, Notification, Project, ProjectRef, Settings,
    SetupOutput, SpeechModel, Spend, Task, TaskRef, Terminal, TerminalOutput, Thread, ThreadEvent,
    ThreadRef,
};

/// Declares every notification once: the `Notice` enum ferrod sends and the table the
/// TypeScript client is typed by.
macro_rules! notifications {
    ($( $(#[$doc:meta])* $variant:ident: $name:literal ($params:ty); )+) => {
        /// What the daemon tells every client without being asked.
        #[derive(Debug, Clone, PartialEq)]
        pub enum Notice {
            $( $(#[$doc])* $variant($params), )+
        }

        impl Notice {
            #[must_use]
            pub fn method(&self) -> &'static str {
                match self {
                    $( Self::$variant(_) => $name, )+
                }
            }

            fn params(&self) -> Value {
                let params = match self {
                    $( Self::$variant(params) => serde_json::to_value(params), )+
                };
                params.expect("notification params always serialize")
            }
        }

        pub(crate) fn bindings() -> Vec<Binding> {
            vec![$( Binding::new::<$params>($name), )+]
        }
    };
}

notifications! {
    /// An event appended to a thread's log.
    ThreadEvent: "thread.event" (ThreadEvent);
    /// Text streaming onto an item.
    ItemDelta: "thread.delta" (ItemDelta);
    /// A thread's title, state or times changed.
    ThreadUpdated: "thread.updated" (Box<Thread>);
    /// A thread was deleted.
    ThreadRemoved: "thread.removed" (ThreadRef);
    TerminalOutput: "terminal.output" (TerminalOutput);
    /// A terminal started, ended, or printed its web address.
    TerminalUpdated: "terminal.updated" (Terminal);
    /// A task was proposed, approved or started.
    TaskUpdated: "task.updated" (Task);
    /// A task was discarded, or replaced when the Planner planned again.
    TaskRemoved: "task.removed" (TaskRef);
    /// A project was added, or changed.
    ProjectUpdated: "project.updated" (Project);
    /// A project was removed; its threads were archived.
    ProjectRemoved: "project.removed" (ProjectRef);
    /// A clone the user started got further.
    CloneProgress: "project.cloneProgress" (CloneProgress);
    SettingsUpdated: "settings.updated" (Settings);
    /// An agent reported what a turn cost.
    SpendUpdated: "spend.updated" (Spend);
    /// Spend crossed the share of a cap the user is warned at.
    BudgetWarned: "budget.warned" (BudgetWarned);
    /// A thread's setup printed a line.
    SetupOutput: "setup.output" (SetupOutput);
    /// The speech model was downloaded, removed, or got further along downloading.
    SpeechUpdated: "speech.updated" (SpeechModel);
}

impl From<&Notice> for Notification {
    fn from(notice: &Notice) -> Self {
        Self::new(notice.method(), notice.params())
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::{EventBody, Item, ItemKind, ItemStatus, Millis, ThreadId, TurnId};

    #[test]
    fn a_thread_event_goes_out_as_a_json_rpc_notification() {
        let thread = ThreadId::new();
        let turn = TurnId::new();
        let notice = Notice::ThreadEvent(ThreadEvent {
            thread,
            seq: 3,
            at: Millis(1_700_000_000_000),
            body: EventBody::Item {
                turn,
                item: Item {
                    id: "m1:0".into(),
                    status: ItemStatus::Done,
                    kind: ItemKind::AssistantMessage {
                        text: "done".into(),
                    },
                },
            },
        });

        assert_eq!(
            serde_json::to_value(Notification::from(&notice)).expect("serializes"),
            json!({
                "jsonrpc": "2.0",
                "method": "thread.event",
                "params": {
                    "thread": thread.to_string(),
                    "seq": 3,
                    "at": 1_700_000_000_000_i64,
                    "body": {
                        "type": "item",
                        "turn": turn.to_string(),
                        "item": {
                            "id": "m1:0",
                            "status": "done",
                            "kind": {"type": "assistantMessage", "text": "done"},
                        },
                    },
                },
            })
        );
    }

    #[test]
    fn a_turns_totals_go_out_in_camel_case() {
        let body = EventBody::TurnEnded {
            turn: TurnId::new(),
            status: crate::TurnStatus::Completed,
            error: None,
            duration_ms: Some(1200),
            cost_micros: Some(40_000),
            model: Some("claude-opus-5-5".into()),
        };
        let value = serde_json::to_value(&body).expect("serializes");
        assert_eq!(value["durationMs"], 1200);
        assert_eq!(value["costMicros"], 40_000);
        assert_eq!(value["model"], "claude-opus-5-5");
    }
}
