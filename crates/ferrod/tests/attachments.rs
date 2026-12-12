mod common;

use std::fs;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use ferro_protocol::{Attachment, EventBody, Outcome, Thread, ThreadEvent, ThreadState};
use serde_json::json;

use self::common::{Client, LONG_IDLE, add_project, daemon, settled};

/// Answers each message, noting its arguments in `args` and each message it hears in `heard`.
const HEARS: &str = r#"#!/bin/sh
here=$(dirname "$0")
# Naming a thread is a one-off call, not a session start.
case "$*" in *--no-session-persistence*) exit 1 ;; esac
echo "$*" >> "$here/args"
while IFS= read -r line; do
  case "$line" in
    *'"type":"user"'*)
      printf '%s\n' "$line" >> "$here/heard"
      echo '{"type":"system","subtype":"init","session_id":"s-1"}'
      echo '{"type":"result","subtype":"success","is_error":false,"result":"ok","session_id":"s-1"}'
      ;;
  esac
done
"#;

async fn attach(client: &mut Client, name: &str, bytes: &[u8]) -> Attachment {
    client
        .result(
            "attachment.add",
            json!({ "name": name, "data": STANDARD.encode(bytes) }),
        )
        .await
}

#[tokio::test]
async fn an_attachment_moves_to_its_thread_and_the_agent_hears_where() {
    let running = daemon(Some(HEARS), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;

    let staged = attach(&mut client, "../shot.png", b"png").await;
    assert_eq!((staged.name.as_str(), staged.size), ("shot.png", 3));
    assert!(staged.path.starts_with(running.home.attachments()));

    let thread: Thread = client
        .result(
            "thread.create",
            json!({ "project": project.id, "prompt": "Fix this", "provider": "claude", "model": null, "effort": null, "workflow": null, "kind": "task", "workIn": "worktree", "from": null, "attachments": [staged.id] }),
        )
        .await;
    settled(&mut client, &thread, ThreadState::Idle).await;

    let moved = running
        .home
        .attachments()
        .join(thread.id.to_string())
        .join(staged.id.to_string())
        .join("shot.png");
    assert_eq!(fs::read(&moved).expect("the moved file"), b"png");
    assert!(!staged.path.exists(), "it left the staging folder");

    let events: Vec<ThreadEvent> = client
        .result("thread.events", json!({ "thread": thread.id, "after": 0 }))
        .await;
    let Some(EventBody::TurnStarted {
        prompt,
        attachments,
        ..
    }) = events.first().map(|event| &event.body)
    else {
        panic!("the thread starts with its turn");
    };
    assert_eq!(prompt, "Fix this", "the log keeps the user's own words");
    let paths: Vec<_> = attachments.iter().map(|each| each.path.clone()).collect();
    assert_eq!(paths, std::slice::from_ref(&moved));

    let heard = fs::read_to_string(running.dir.path().join("heard")).expect("heard");
    assert!(
        heard.contains(&format!(
            "Fix this\\n\\nAttached files, to read from these paths:\\n- {}",
            moved.display()
        )),
        "{heard}"
    );
    let args = fs::read_to_string(running.dir.path().join("args")).expect("args");
    assert!(
        args.contains(&format!(
            "--add-dir {}",
            running.home.attachments().display()
        )),
        "{args}"
    );

    let deleted = client
        .call(
            "thread.delete",
            json!({ "thread": thread.id, "tasks": null }),
        )
        .await;
    assert!(matches!(deleted.outcome, Outcome::Result(_)), "{deleted:?}");
    assert!(
        !running
            .home
            .attachments()
            .join(thread.id.to_string())
            .exists(),
        "a deleted thread's attachments go with it"
    );
}

#[tokio::test]
async fn an_attachment_stays_with_its_thread_and_must_be_waiting() {
    let running = daemon(Some(HEARS), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let staged = attach(&mut client, "notes.txt", b"hi").await;
    let thread: Thread = client
        .result(
            "thread.create",
            json!({ "project": project.id, "prompt": "Read it", "provider": "claude", "model": null, "effort": null, "workflow": null, "kind": "task", "workIn": "worktree", "from": null, "attachments": [staged.id] }),
        )
        .await;
    settled(&mut client, &thread, ThreadState::Idle).await;

    let resent = client
        .call(
            "turn.send",
            json!({ "thread": thread.id, "prompt": "Read it again", "mode": "now", "attachments": [staged.id] }),
        )
        .await;
    assert!(
        matches!(resent.outcome, Outcome::Result(_)),
        "resending in its thread sends the file it took: {resent:?}"
    );
    settled(&mut client, &thread, ThreadState::Idle).await;
    let heard = fs::read_to_string(running.dir.path().join("heard")).expect("heard");
    assert_eq!(heard.matches("notes.txt").count(), 2, "{heard}");

    let other: Thread = client
        .result(
            "thread.create",
            json!({ "project": project.id, "prompt": "Elsewhere", "provider": "claude", "model": null, "effort": null, "workflow": null, "kind": "task", "workIn": "worktree", "from": null, "attachments": [] }),
        )
        .await;
    settled(&mut client, &other, ThreadState::Idle).await;
    let again = client
        .call(
            "turn.send",
            json!({ "thread": other.id, "prompt": "Again", "mode": "now", "attachments": [staged.id] }),
        )
        .await;
    let Outcome::Error(error) = again.outcome else {
        panic!("a sent attachment can't go to another thread");
    };
    assert_eq!(
        error.message,
        format!("there's no attachment {} waiting to be sent", staged.id)
    );

    let huge = client
        .call(
            "attachment.add",
            json!({ "name": "big.bin", "data": "A".repeat(36 * 1024 * 1024) }),
        )
        .await;
    let Outcome::Error(error) = huge.outcome else {
        panic!("an oversized file is refused");
    };
    assert_eq!(
        error.message,
        "“big.bin” is over 25 MB; mention its path instead"
    );
}
