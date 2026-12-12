mod common;

use ferro_protocol::{Effort, Outcome, Thread, ThreadRef, ThreadState};
use serde_json::{Value, json};

use self::common::{Client, LONG_IDLE, add_project, create, daemon, git, settled};

/// Answers each message at once.
const REPLIES: &str = r#"#!/bin/sh
while IFS= read -r line; do
  case "$line" in
    *'"type":"user"'*)
      echo '{"type":"system","subtype":"init","session_id":"s-1"}'
      echo '{"type":"result","subtype":"success","is_error":false,"result":"ok","session_id":"s-1"}'
      ;;
  esac
done
"#;

/// Answers each message at once, noting the arguments of each start in `args`.
const NOTES_ARGS: &str = r#"#!/bin/sh
# Naming a thread is a one-off call, not a session start.
case "$*" in *--no-session-persistence*) exit 1 ;; esac
echo "$*" >> "$(dirname "$0")/args"
while IFS= read -r line; do
  case "$line" in
    *'"type":"user"'*)
      echo '{"type":"system","subtype":"init","session_id":"s-1"}'
      echo '{"type":"result","subtype":"success","is_error":false,"result":"ok","session_id":"s-1"}'
      ;;
  esac
done
"#;

/// Leaves a file behind, then works until stopped.
const WORKS: &str = r"#!/bin/sh
echo draft > unsaved.txt
while IFS= read -r line; do :; done
";

async fn send(client: &mut Client, thread: &Thread, prompt: &str) {
    let _: Value = client
        .result(
            "turn.send",
            json!({ "thread": thread.id, "prompt": prompt, "mode": "now" }),
        )
        .await;
    settled(client, thread, ThreadState::Idle).await;
}

async fn listed(client: &mut Client) -> Vec<Thread> {
    client.result("thread.list", Value::Null).await
}

async fn refused(client: &mut Client, method: &str, params: Value) -> String {
    match client.call(method, params).await.outcome {
        Outcome::Error(error) => error.message,
        Outcome::Result(value) => panic!("{method} should fail, got {value}"),
    }
}

#[tokio::test]
async fn a_rename_is_cleaned_up_and_keeps_the_thread_in_place() {
    let running = daemon(Some(REPLIES), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let thread = create(&mut client, &project, "Say hi").await;
    let thread = settled(&mut client, &thread, ThreadState::Idle).await;

    let renamed: Thread = client
        .result(
            "thread.rename",
            json!({ "thread": thread.id, "title": "  Greet\n the   user " }),
        )
        .await;

    assert_eq!(renamed.title, "Greet the user");
    assert_eq!(
        renamed.updated_at, thread.updated_at,
        "a rename doesn't reorder"
    );
    let message = refused(
        &mut client,
        "thread.rename",
        json!({ "thread": thread.id, "title": " \n" }),
    )
    .await;
    assert_eq!(message, "a title needs 1 to 120 characters");

    let pinned: Thread = client
        .result("thread.pin", json!({ "thread": thread.id, "pinned": true }))
        .await;
    assert!(pinned.pinned_at.is_some());
    let unpinned: Thread = client
        .result(
            "thread.pin",
            json!({ "thread": thread.id, "pinned": false }),
        )
        .await;
    assert_eq!(unpinned.pinned_at, None);
}

#[tokio::test]
async fn an_archived_thread_leaves_the_list_and_cant_run_until_restored() {
    let running = daemon(Some(REPLIES), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let thread = create(&mut client, &project, "Say hi").await;
    settled(&mut client, &thread, ThreadState::Idle).await;

    let archived: Thread = client
        .result("thread.archive", json!({ "thread": thread.id }))
        .await;

    assert!(archived.archived_at.is_some());
    assert_eq!(listed(&mut client).await, []);
    let shelf: Vec<Thread> = client.result("thread.archived", Value::Null).await;
    assert_eq!(shelf, std::slice::from_ref(&archived));
    let message = refused(
        &mut client,
        "turn.send",
        json!({ "thread": thread.id, "prompt": "Again" }),
    )
    .await;
    assert_eq!(message, "the thread is archived; restore it first");

    let restored: Thread = client
        .result("thread.unarchive", json!({ "thread": thread.id }))
        .await;
    assert_eq!(restored.archived_at, None);
    assert_eq!(listed(&mut client).await, [restored]);
}

#[tokio::test]
async fn a_running_thread_cant_be_archived_but_can_be_deleted_with_its_worktree() {
    let running = daemon(Some(WORKS), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let thread = create(&mut client, &project, "Work on it").await;
    let worktree = thread.worktree.path.clone();
    assert_eq!(thread.state, ThreadState::Running);
    let turn_refs = git(&project.path, &["for-each-ref", "refs/ferro/turns/"]);
    assert!(!turn_refs.is_empty(), "the turn's start was snapshot");

    let message = refused(
        &mut client,
        "thread.archive",
        json!({ "thread": thread.id }),
    )
    .await;
    assert_eq!(
        message,
        "the thread is still working or waiting for you; stop it or answer it first"
    );

    client
        .result::<()>(
            "thread.delete",
            json!({ "thread": thread.id, "tasks": null }),
        )
        .await;

    let removed: ThreadRef = client
        .notification("thread.removed", |removed: &ThreadRef| {
            removed.thread == thread.id
        })
        .await;
    assert_eq!(removed.thread, thread.id);
    assert_eq!(listed(&mut client).await, []);
    assert!(
        !worktree.exists(),
        "the worktree and its unsaved file are gone"
    );
    let branches = git(
        &project.path,
        &["branch", "--list", &thread.worktree.branch],
    );
    assert_eq!(branches, "", "the branch is gone");
    assert_eq!(
        git(&project.path, &["for-each-ref", "refs/ferro/turns/"]),
        ""
    );
    assert!(
        project.path.join(".git").exists(),
        "the project itself stays"
    );
}

#[tokio::test]
async fn a_new_model_starts_the_next_turn_in_a_resumed_session() {
    let running = daemon(Some(NOTES_ARGS), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let thread = create(&mut client, &project, "Say hi").await;
    let thread = settled(&mut client, &thread, ThreadState::Idle).await;

    let switched: Thread = client
        .result(
            "thread.setModel",
            json!({ "thread": thread.id, "model": "opus", "effort": "high" }),
        )
        .await;
    assert_eq!(
        (switched.model.as_deref(), switched.effort),
        (Some("opus"), Some(Effort::High))
    );
    send(&mut client, &thread, "Again").await;
    send(&mut client, &thread, "Once more").await;

    let starts = std::fs::read_to_string(running.dir.path().join("args")).expect("args");
    let starts: Vec<&str> = starts.lines().collect();
    assert_eq!(starts.len(), 2, "one restart, then the session is kept");
    assert!(!starts[0].contains("--model"), "{}", starts[0]);
    assert!(
        starts[1].contains("--model opus --effort high") && starts[1].contains("--resume s-1"),
        "{}",
        starts[1]
    );
}
