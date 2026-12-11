//! Drives `ClaudeSession` against a stand-in `claude` script.

use std::fs;
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};
use std::time::Duration;

use ferro_agents::{AgentEvent, ClaudeSession, Mode, SessionParams};
use ferro_protocol::{Item, ItemKind, ItemStatus, TurnStatus};
use tempfile::TempDir;
use tokio::sync::mpsc;
use tokio::time::timeout;

const WAIT: Duration = Duration::from_secs(10);
const POLL: Duration = Duration::from_millis(20);

/// Answers each user message with one text reply, as `claude` 2.x does in stream-json.
const REPLIES: &str = r#"#!/bin/sh
printf '%s\n' "$@" > args
while IFS= read -r line; do
  case "$line" in
    *'"type":"user"'*)
      echo '{"type":"system","subtype":"init","session_id":"s-1"}'
      echo '{"type":"assistant","message":{"id":"m1","model":"claude-sonnet-5-5","content":[{"type":"text","text":"hi there"}]}}'
      echo '{"type":"result","subtype":"success","is_error":false,"result":"hi there","session_id":"s-1"}'
      ;;
  esac
done
"#;

/// Fails the way a missing login does, leaving a command running.
const FAILS: &str = r#"#!/bin/sh
sleep 30 &
echo $! > child
echo "Error: not logged in" >&2
read -r line
exit 1
"#;

/// Starts a command and keeps reading, as Claude does mid-turn.
const WORKS: &str = r"#!/bin/sh
sleep 30 > /dev/null 2>&1 &
echo $! > child
while IFS= read -r line; do :; done
";

fn fake_claude(dir: &Path, script: &str) -> PathBuf {
    let program = dir.join("claude");
    fs::write(&program, script).expect("writes the script");
    fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).expect("marks it runnable");
    program
}

async fn start(
    dir: &TempDir,
    script: &str,
) -> (ClaudeSession, mpsc::UnboundedReceiver<AgentEvent>) {
    let (events, received) = mpsc::unbounded_channel();
    let params = SessionParams {
        program: fake_claude(dir.path(), script),
        cwd: dir.path().to_path_buf(),
        mode: Mode::AcceptEdits,
        model: None,
        effort: None,
        resume: None,
        untrusted: None,
        readable: Vec::new(),
    };
    let session = ClaudeSession::start(params, events).await.expect("starts");
    (session, received)
}

async fn next(events: &mut mpsc::UnboundedReceiver<AgentEvent>) -> AgentEvent {
    timeout(WAIT, events.recv())
        .await
        .expect("an event in time")
        .expect("the session is still reporting")
}

#[tokio::test]
async fn a_turn_reports_the_session_the_reply_and_its_end() {
    let dir = TempDir::new().expect("temp dir");
    let (mut session, mut events) = start(&dir, REPLIES).await;

    session.send("hello").expect("sends");

    assert_eq!(next(&mut events).await, AgentEvent::Session("s-1".into()));
    assert_eq!(
        next(&mut events).await,
        AgentEvent::Item(Item {
            id: "m1:snapshot-1".into(),
            status: ItemStatus::Done,
            kind: ItemKind::AssistantMessage {
                text: "hi there".into()
            },
        })
    );
    assert_eq!(
        next(&mut events).await,
        AgentEvent::Model("claude-sonnet-5-5".into())
    );
    assert_eq!(
        next(&mut events).await,
        AgentEvent::TurnEnded {
            status: TurnStatus::Completed,
            error: None
        }
    );
    let args = fs::read_to_string(dir.path().join("args")).expect("the script saved its args");
    assert!(args.contains("--permission-mode\nacceptEdits\n"), "{args}");
    assert!(args.contains("--session-id\n"), "{args}");
}

#[tokio::test]
async fn an_exit_carries_the_end_of_stderr_and_stops_what_claude_left_running() {
    let dir = TempDir::new().expect("temp dir");
    let (mut session, mut events) = start(&dir, FAILS).await;

    session.send("hello").expect("sends");

    assert_eq!(
        next(&mut events).await,
        AgentEvent::Exited {
            error: Some("Error: not logged in".into())
        }
    );
    stopped(child_of(&dir)).await;
}

#[tokio::test]
async fn dropping_the_session_stops_claude_and_its_commands() {
    let dir = TempDir::new().expect("temp dir");
    let (session, mut events) = start(&dir, WORKS).await;
    let child = timeout(WAIT, async {
        loop {
            if let Ok(text) = fs::read_to_string(dir.path().join("child"))
                && let Ok(pid) = text.trim().parse()
            {
                break pid;
            }
            tokio::time::sleep(POLL).await;
        }
    })
    .await
    .expect("the script starts its command");
    assert!(alive(child));

    drop(session);

    assert_eq!(next(&mut events).await, AgentEvent::Exited { error: None });
    stopped(child).await;
}

fn child_of(dir: &TempDir) -> i32 {
    fs::read_to_string(dir.path().join("child"))
        .expect("the script saved its command's pid")
        .trim()
        .parse()
        .expect("a pid")
}

fn alive(pid: i32) -> bool {
    nix::sys::signal::kill(nix::unistd::Pid::from_raw(pid), None).is_ok()
}

/// Waits for `pid` to go: a killed process lingers until its new parent reaps it.
async fn stopped(pid: i32) {
    timeout(WAIT, async {
        while alive(pid) {
            tokio::time::sleep(POLL).await;
        }
    })
    .await
    .expect("the command stops");
}
