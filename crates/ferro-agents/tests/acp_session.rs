//! Drives `AcpSession` against a stand-in ACP agent script.

use std::fs;
use std::os::unix::fs::PermissionsExt as _;
use std::time::Duration;

use ferro_agents::{AcpSession, AgentEvent, Mode, SessionParams};
use ferro_protocol::{Item, ItemKind, ItemStatus, TurnStatus};
use tempfile::TempDir;
use tokio::sync::mpsc;
use tokio::time::timeout;

const WAIT: Duration = Duration::from_secs(10);

/// Answers by method, as `agy acp` does, and replies to each prompt with one line of text.
const AGENT: &str = r#"#!/bin/sh
while IFS= read -r line; do
  printf '%s\n' "$line" >> "$(dirname "$0")/input"
  id=$(printf '%s' "$line" | sed -n 's/.*"id":\([0-9]*\).*/\1/p')
  case "$line" in
    *'"method":"initialize"'*)
      echo "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{\"protocolVersion\":1}}" ;;
    *'"method":"session/new"'*)
      echo "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{\"sessionId\":\"s-1\"}}" ;;
    *'"method":"session/prompt"'*)
      echo '{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"s-1","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"hi there"}}}}'
      echo "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{\"stopReason\":\"end_turn\"}}" ;;
    *'"id":'*)
      echo "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{}}" ;;
  esac
done
"#;

fn params(dir: &TempDir, instructions: Option<&str>) -> SessionParams {
    let program = dir.path().join("agy");
    fs::write(&program, AGENT).expect("writes the script");
    fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).expect("marks it runnable");
    SessionParams {
        program,
        cwd: dir.path().to_path_buf(),
        mode: Mode::Auto,
        model: None,
        effort: None,
        resume: None,
        untrusted: None,
        readable: Vec::new(),
        tools: None,
        instructions: instructions.map(str::to_owned),
    }
}

/// Events until the turn ends.
async fn turn(received: &mut mpsc::UnboundedReceiver<AgentEvent>) -> Vec<AgentEvent> {
    let mut seen = Vec::new();
    while let Some(event) = timeout(WAIT, received.recv())
        .await
        .expect("events in time")
    {
        let ended = matches!(event, AgentEvent::TurnEnded { .. });
        seen.push(event);
        if ended {
            break;
        }
    }
    seen
}

#[tokio::test]
async fn a_prompt_sent_before_the_session_opens_runs_once_it_does() {
    let dir = TempDir::new().expect("temp dir");
    let (events, mut received) = mpsc::unbounded_channel();
    let mut session = AcpSession::start(params(&dir, None), events)
        .await
        .expect("starts");

    session.send("hello").expect("sends");

    let seen = turn(&mut received).await;
    assert_eq!(seen.first(), Some(&AgentEvent::Session("s-1".into())));
    assert!(seen.contains(&AgentEvent::Item(Item {
        id: "message-1".into(),
        status: ItemStatus::Done,
        kind: ItemKind::AssistantMessage {
            text: "hi there".into(),
        },
    })));
    assert_eq!(
        seen.last(),
        Some(&AgentEvent::TurnEnded {
            status: TurnStatus::Completed,
            error: None,
        })
    );
}

#[tokio::test]
async fn a_named_agents_instructions_open_the_first_prompt_only() {
    let dir = TempDir::new().expect("temp dir");
    let (events, mut received) = mpsc::unbounded_channel();
    let mut session = AcpSession::start(params(&dir, Some("Use sentence case.")), events)
        .await
        .expect("starts");

    session.send("hello").expect("sends");
    turn(&mut received).await;
    session.send("again").expect("sends");
    turn(&mut received).await;

    let input = fs::read_to_string(dir.path().join("input")).expect("input");
    let prompts: Vec<String> = input
        .lines()
        .filter_map(|line| serde_json::from_str::<serde_json::Value>(line).ok())
        .filter(|message| message["method"] == "session/prompt")
        .map(|message| {
            message["params"]["prompt"][0]["text"]
                .as_str()
                .unwrap_or_default()
                .to_owned()
        })
        .collect();
    assert_eq!(
        prompts,
        [
            "<instructions>\nUse sentence case.\n</instructions>\n\nhello",
            "again"
        ]
    );
}
