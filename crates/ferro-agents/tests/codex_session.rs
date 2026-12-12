//! Drives `CodexSession` against a stand-in `codex app-server` script.

use std::fs;
use std::os::unix::fs::PermissionsExt as _;
use std::path::Path;
use std::time::Duration;

use ferro_agents::{AgentEvent, CodexSession, Mode, Resume, SessionParams};
use ferro_protocol::ItemKind;
use serde_json::Value;
use tempfile::TempDir;
use tokio::sync::mpsc;
use tokio::time::{sleep, timeout};

const WAIT: Duration = Duration::from_secs(10);
const POLL: Duration = Duration::from_millis(20);

/// Answers the handshake, starts each turn as `turn-1` once `go` exists, and refuses a
/// message for the turn that says "late", the way Codex does when the turn already ended.
const APP_SERVER: &str = r#"#!/bin/sh
while IFS= read -r line; do
  printf '%s\n' "$line" >> input
  id=$(printf '%s' "$line" | sed -n 's/^{"id":\([0-9]*\).*/\1/p')
  case "$line" in
    *'"method":"initialize"'*) echo "{\"id\":$id,\"result\":{}}" ;;
    *'"method":"thread/start"'*) echo "{\"id\":$id,\"result\":{\"thread\":{\"id\":\"t-1\"}}}" ;;
    *'"method":"thread/fork"'*) echo "{\"id\":$id,\"result\":{\"thread\":{\"id\":\"t-2\"}}}" ;;
    *'"method":"turn/start"'*)
      echo "{\"id\":$id,\"result\":{}}"
      while [ ! -e go ]; do sleep 0.02; done
      echo '{"method":"turn/started","params":{"turn":{"id":"turn-1"}}}'
      ;;
    *'"method":"turn/steer"'*late*) echo "{\"id\":$id,\"error\":{\"code\":-32600,\"message\":\"no active turn\"}}" ;;
    *'"method":"turn/steer"'*) echo "{\"id\":$id,\"result\":{\"turnId\":\"turn-1\"}}" ;;
  esac
done
"#;

async fn start(dir: &Path) -> (CodexSession, mpsc::UnboundedReceiver<AgentEvent>) {
    start_with(dir, None, None).await
}

async fn start_with(
    dir: &Path,
    instructions: Option<&str>,
    resume: Option<Resume>,
) -> (CodexSession, mpsc::UnboundedReceiver<AgentEvent>) {
    let program = dir.join("codex");
    fs::write(&program, APP_SERVER).expect("writes the script");
    fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).expect("marks it runnable");
    let (events, received) = mpsc::unbounded_channel();
    let params = SessionParams {
        program,
        cwd: dir.to_path_buf(),
        mode: Mode::AcceptEdits,
        model: None,
        effort: None,
        resume,
        untrusted: None,
        readable: Vec::new(),
        tools: None,
        instructions: instructions.map(str::to_owned),
    };
    let session = CodexSession::start(params, events).await.expect("starts");
    (session, received)
}

/// The `turn/steer` requests Codex received, once there are `count` of them.
async fn steers(dir: &Path, count: usize) -> Vec<Value> {
    requests(dir, "turn/steer", count).await
}

/// The `method` requests Codex received, once there are `count` of them.
async fn requests(dir: &Path, method: &str, count: usize) -> Vec<Value> {
    timeout(WAIT, async {
        loop {
            let input = fs::read_to_string(dir.join("input")).unwrap_or_default();
            let steers: Vec<Value> = input
                .lines()
                .filter_map(|line| serde_json::from_str::<Value>(line).ok())
                .filter(|message| message["method"] == method)
                .collect();
            if steers.len() >= count {
                return steers;
            }
            sleep(POLL).await;
        }
    })
    .await
    .expect("the steers in time")
}

fn text(steer: &Value) -> &str {
    steer["params"]["input"][0]["text"]
        .as_str()
        .expect("a text input")
}

#[tokio::test]
async fn a_message_for_the_running_turn_waits_until_codex_names_the_turn() {
    let dir = TempDir::new().expect("temp dir");
    let (mut session, _events) = start(dir.path()).await;

    session.send("first").expect("sends");
    session.steer("also this").expect("takes the message");
    sleep(Duration::from_millis(200)).await;
    assert!(
        steers(dir.path(), 0).await.is_empty(),
        "nothing goes out before the turn has an id"
    );

    fs::write(dir.path().join("go"), "").expect("lets the turn start");
    let sent = steers(dir.path(), 1).await;
    assert_eq!(text(&sent[0]), "also this");
    assert_eq!(sent[0]["params"]["expectedTurnId"], "turn-1");
    assert_eq!(sent[0]["params"]["threadId"], "t-1");

    session.steer("and that").expect("takes the message");
    let sent = steers(dir.path(), 2).await;
    assert_eq!(text(&sent[1]), "and that");
}

#[tokio::test]
async fn a_message_codex_refuses_is_reported_without_ending_the_turn() {
    let dir = TempDir::new().expect("temp dir");
    fs::write(dir.path().join("go"), "").expect("lets turns start");
    let (mut session, mut events) = start(dir.path()).await;
    session.send("first").expect("sends");
    steers(dir.path(), 0).await;
    sleep(Duration::from_millis(200)).await;

    session.steer("too late").expect("takes the message");
    let event = timeout(WAIT, async {
        loop {
            match events.recv().await.expect("the session is still reporting") {
                AgentEvent::Item(item) => return item,
                AgentEvent::TurnEnded { .. } => panic!("the turn ended"),
                _ => {}
            }
        }
    })
    .await
    .expect("an error in time");
    assert_eq!(
        event.kind,
        ItemKind::Error {
            message: "Codex didn't take the message: no active turn".into()
        }
    );
}

#[tokio::test]
async fn a_named_agents_instructions_go_to_codex_as_developer_instructions() {
    let dir = TempDir::new().expect("temp dir");
    let (mut session, _events) = start_with(dir.path(), Some("Use sentence case."), None).await;
    session.send("first").expect("sends");

    let started = requests(dir.path(), "thread/start", 1).await;
    assert_eq!(
        started[0]["params"]["developerInstructions"],
        "Use sentence case."
    );
}

#[tokio::test]
async fn a_forked_session_copies_codexs_thread_and_carries_on_in_the_copy() {
    let dir = TempDir::new().expect("temp dir");
    let (_session, mut events) =
        start_with(dir.path(), None, Some(Resume::Fork("t-1".into()))).await;

    let forks = requests(dir.path(), "thread/fork", 1).await;
    assert_eq!(forks[0]["params"]["threadId"], "t-1");
    let session = timeout(WAIT, async {
        loop {
            if let AgentEvent::Session(id) = events.recv().await.expect("still reporting") {
                return id;
            }
        }
    })
    .await
    .expect("the copy in time");
    assert_eq!(session, "t-2");
    assert_eq!(
        requests(dir.path(), "thread/resume", 0).await,
        Vec::<Value>::new()
    );
}
