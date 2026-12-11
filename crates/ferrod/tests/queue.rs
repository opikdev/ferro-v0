mod common;

use std::time::Duration;

use ferro_protocol::{Queue, Thread, ThreadState};
use ferrod::Options;
use serde_json::{Value, json};

use self::common::{Client, LONG_IDLE, Running, add_project, create, daemon, log, settled, spawn};

/// Holds turn `n` open until the file `go-n` exists, takes a message for the running turn as
/// Claude does at a tool call, echoing it back and noting it in `taken`, and ends a turn it's
/// told to stop.
const HOLDS: &str = r#"#!/bin/sh
n=0
while IFS= read -r line; do
  case "$line" in
    *'"subtype":"interrupt"'*)
      echo '{"type":"result","subtype":"error_during_execution","is_error":true,"session_id":"s-1"}'
      ;;
    *'"uuid"'*)
      uuid=$(printf '%s' "$line" | sed -n 's/.*"uuid":"\([^"]*\)".*/\1/p')
      echo "{\"type\":\"user\",\"uuid\":\"$uuid\",\"message\":{\"role\":\"user\",\"content\":[]}}"
      echo "$uuid" >> taken
      ;;
    *'"type":"user"'*)
      n=$((n+1))
      echo '{"type":"system","subtype":"init","session_id":"s-1"}'
      (
        while [ ! -e "go-$n" ]; do sleep 0.02; done
        echo "{\"type\":\"assistant\",\"message\":{\"id\":\"m$n\",\"model\":\"claude-sonnet-5-5\",\"content\":[{\"type\":\"text\",\"text\":\"reply $n\"}]}}"
        echo '{"type":"result","subtype":"success","is_error":false,"result":"done","session_id":"s-1"}'
      ) &
      ;;
  esac
done
"#;

/// Waits until the agent has taken `count` messages into its running turn.
async fn taken(thread: &Thread, count: usize) {
    tokio::time::timeout(common::WAIT, async {
        loop {
            let taken =
                std::fs::read_to_string(thread.worktree.path.join("taken")).unwrap_or_default();
            if taken.lines().count() >= count {
                return;
            }
            tokio::time::sleep(POLL).await;
        }
    })
    .await
    .expect("the agent took the messages in time");
}

const POLL: Duration = Duration::from_millis(20);

/// Lets the agent finish turn `n`.
fn finish(thread: &Thread, n: u32) {
    std::fs::write(thread.worktree.path.join(format!("go-{n}")), "").expect("writes the go file");
}

async fn send(client: &mut Client, thread: &Thread, prompt: &str, mode: &str) {
    let () = client
        .result(
            "turn.send",
            json!({ "thread": thread.id, "prompt": prompt, "mode": mode }),
        )
        .await;
}

/// The queue's messages once it holds exactly these.
async fn queued(client: &mut Client, thread: &Thread, prompts: &[&str]) -> Queue {
    let updated: Thread = client
        .notification("thread.updated", |updated: &Thread| {
            updated.id == thread.id && texts(&updated.queue) == prompts
        })
        .await;
    updated.queue
}

fn texts(queue: &Queue) -> Vec<&str> {
    queue
        .prompts
        .iter()
        .map(|queued| queued.prompt.as_str())
        .collect()
}

async fn started(running: &Running) -> (Client, Thread) {
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let thread = create(&mut client, &project, "First").await;
    (client, thread)
}

#[tokio::test]
async fn messages_sent_while_the_thread_works_go_out_in_order_as_it_frees_up() {
    let running = daemon(Some(HOLDS), LONG_IDLE).await;
    let (mut client, thread) = started(&running).await;

    send(&mut client, &thread, "Second", "queue").await;
    send(&mut client, &thread, "Third", "queue").await;
    let queue = queued(&mut client, &thread, &["Second", "Third"]).await;
    let third = queue.prompts[1].id;
    let () = client
        .result(
            "queue.edit",
            json!({ "thread": thread.id, "id": third, "prompt": "Third, edited" }),
        )
        .await;
    queued(&mut client, &thread, &["Second", "Third, edited"]).await;

    finish(&thread, 1);
    queued(&mut client, &thread, &["Third, edited"]).await;
    finish(&thread, 2);
    queued(&mut client, &thread, &[]).await;
    finish(&thread, 3);
    settled(&mut client, &thread, ThreadState::Idle).await;

    assert_eq!(
        log(&mut client, &thread).await,
        [
            "started: First",
            "reply: reply 1",
            "ended completed",
            "started: Second",
            "reply: reply 2",
            "ended completed",
            "started: Third, edited",
            "reply: reply 3",
            "ended completed",
        ]
    );
}

#[tokio::test]
async fn a_message_sent_once_the_thread_is_free_starts_at_once() {
    let running = daemon(Some(HOLDS), LONG_IDLE).await;
    let (mut client, thread) = started(&running).await;
    finish(&thread, 1);
    settled(&mut client, &thread, ThreadState::Idle).await;

    send(&mut client, &thread, "Second", "queue").await;
    settled(&mut client, &thread, ThreadState::Running).await;
    let threads: Vec<Thread> = client.result("thread.list", Value::Null).await;
    assert_eq!(threads[0].queue, Queue::default());
}

#[tokio::test]
async fn a_stop_holds_the_queue_until_the_user_resumes_it() {
    let running = daemon(Some(HOLDS), LONG_IDLE).await;
    let (mut client, thread) = started(&running).await;
    send(&mut client, &thread, "Later", "queue").await;
    queued(&mut client, &thread, &["Later"]).await;

    let () = client
        .result("turn.interrupt", json!({ "thread": thread.id }))
        .await;
    let held: Thread = client
        .notification("thread.updated", |updated: &Thread| {
            updated.id == thread.id && updated.queue.paused
        })
        .await;
    assert_eq!(texts(&held.queue), ["Later"]);

    let () = client
        .result("queue.resume", json!({ "thread": thread.id }))
        .await;
    queued(&mut client, &thread, &[]).await;
    finish(&thread, 2);
    settled(&mut client, &thread, ThreadState::Idle).await;
    assert_eq!(
        log(&mut client, &thread).await,
        [
            "started: First",
            "ended interrupted",
            "started: Later",
            "reply: reply 2",
            "ended completed",
        ]
    );
}

#[tokio::test]
async fn a_removed_message_never_goes_out() {
    let running = daemon(Some(HOLDS), LONG_IDLE).await;
    let (mut client, thread) = started(&running).await;
    send(&mut client, &thread, "Never mind", "queue").await;
    let queue = queued(&mut client, &thread, &["Never mind"]).await;

    let () = client
        .result(
            "queue.remove",
            json!({ "thread": thread.id, "id": queue.prompts[0].id }),
        )
        .await;
    queued(&mut client, &thread, &[]).await;
    finish(&thread, 1);
    settled(&mut client, &thread, ThreadState::Idle).await;
    assert_eq!(
        log(&mut client, &thread).await,
        ["started: First", "reply: reply 1", "ended completed"]
    );
}

#[tokio::test]
async fn a_message_steered_into_the_running_turn_joins_it() {
    let running = daemon(Some(HOLDS), LONG_IDLE).await;
    let (mut client, thread) = started(&running).await;

    send(&mut client, &thread, "Also cover logging", "steer").await;
    send(&mut client, &thread, "And metrics", "queue").await;
    let queue = queued(&mut client, &thread, &["And metrics"]).await;
    // Sending a queued message now hands it to the running turn too.
    let () = client
        .result(
            "queue.sendNow",
            json!({ "thread": thread.id, "id": queue.prompts[0].id }),
        )
        .await;
    queued(&mut client, &thread, &[]).await;
    // A message that reaches Claude after its answer runs as a turn of its own, which this
    // stand-in doesn't do.
    taken(&thread, 2).await;
    finish(&thread, 1);
    settled(&mut client, &thread, ThreadState::Idle).await;

    assert_eq!(
        log(&mut client, &thread).await,
        [
            "started: First",
            "steered: Also cover logging",
            "steered: And metrics",
            "reply: reply 1",
            "ended completed",
        ]
    );
}

#[tokio::test]
async fn a_queue_a_stopped_daemon_left_waits_to_be_resumed() {
    let running = daemon(Some(HOLDS), LONG_IDLE).await;
    let (mut client, thread) = started(&running).await;
    send(&mut client, &thread, "Later", "queue").await;
    queued(&mut client, &thread, &["Later"]).await;

    running.task.abort();
    let Running { dir, home, task } = running;
    assert!(task.await.expect_err("aborted").is_cancelled());
    let running = spawn(
        dir,
        home,
        Options {
            idle_timeout: LONG_IDLE,
            ..Options::default()
        },
    )
    .await;
    let mut client = Client::connect(&running.home).await;
    let threads: Vec<Thread> = client.result("thread.list", Value::Null).await;
    assert_eq!(
        (texts(&threads[0].queue), threads[0].queue.paused),
        (vec!["Later"], true)
    );
}
