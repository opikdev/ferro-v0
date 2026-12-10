mod common;

use std::collections::HashMap;
use std::path::Path;
use std::time::Duration;

use ferro_protocol::{
    EventBody, FileChange, ItemKind, Project, Runtime, Thread, ThreadEvent, ThreadState, TurnId,
};
use ferrod::Options;
use serde_json::{Value, json};

use self::common::{
    Client, LONG_IDLE, Running, SHORT_IDLE, fake_claude, git, git_repo, spawn, stopped,
};

/// Notes where it runs, then answers each message with one reply.
const REPLIES: &str = r#"#!/bin/sh
pwd -P > ran-in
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

/// Adds a line to `notes.txt` for each message, then replies.
const TAKES_NOTES: &str = r#"#!/bin/sh
while IFS= read -r line; do
  case "$line" in
    *'"type":"user"'*)
      echo note >> notes.txt
      echo '{"type":"system","subtype":"init","session_id":"s-1"}'
      echo '{"type":"result","subtype":"success","is_error":false,"result":"noted","session_id":"s-1"}'
      ;;
  esac
done
"#;

/// Takes a message and works on it until stopped.
const WORKS: &str = r"#!/bin/sh
while IFS= read -r line; do :; done
";

async fn daemon(claude: Option<&str>, idle_timeout: Duration) -> Running {
    let (dir, home) = common::temp_home();
    let agents = claude
        .map(|script| (Runtime::Claude, fake_claude(dir.path(), script)))
        .into_iter()
        .collect();
    spawn(
        dir,
        home,
        Options {
            idle_timeout,
            agents,
        },
    )
    .await
}

async fn add_project(client: &mut Client, dir: &Path) -> Project {
    let repo = git_repo(dir);
    client
        .result("project.add", json!({ "path": repo.join(".") }))
        .await
}

async fn create(client: &mut Client, project: &Project, prompt: &str) -> Thread {
    client
        .result(
            "thread.create",
            json!({ "project": project.id, "prompt": prompt, "runtime": "claude", "model": null, "effort": null }),
        )
        .await
}

async fn settled(client: &mut Client, thread: &Thread, state: ThreadState) -> Thread {
    client
        .notification("thread.updated", |updated: &Thread| {
            updated.id == thread.id && updated.state == state
        })
        .await
}

/// The thread's log, one line per event.
async fn log(client: &mut Client, thread: &Thread) -> Vec<String> {
    let events: Vec<ThreadEvent> = client
        .result("thread.events", json!({ "thread": thread.id, "after": 0 }))
        .await;
    let seqs: Vec<u64> = events.iter().map(|event| event.seq).collect();
    let expected: Vec<u64> = (1..).take(seqs.len()).collect();
    assert_eq!(seqs, expected, "events count up from 1 with no gaps");
    events.iter().map(|event| describe(&event.body)).collect()
}

fn describe(body: &EventBody) -> String {
    match body {
        EventBody::TurnStarted { prompt, .. } => format!("started: {prompt}"),
        EventBody::Item { item, .. } => match &item.kind {
            ItemKind::AssistantMessage { text } => format!("reply: {text}"),
            other => format!("item: {other:?}"),
        },
        EventBody::Context { .. } => "context".to_owned(),
        EventBody::TurnEnded { status, error, .. } => {
            let status = serde_json::to_value(status).expect("serializes");
            match error {
                Some(error) => format!("ended {}: {error}", status.as_str().expect("a name")),
                None => format!("ended {}", status.as_str().expect("a name")),
            }
        }
    }
}

#[tokio::test]
async fn a_thread_runs_claude_in_its_own_worktree_and_logs_each_turn() {
    let running = daemon(Some(REPLIES), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    assert_eq!(
        (project.name.as_str(), project.default_branch.as_str()),
        ("repo", "main")
    );
    let again: Project = client
        .result("project.add", json!({ "path": project.path }))
        .await;
    assert_eq!(again, project, "adding a repository twice returns it");

    let thread = create(&mut client, &project, "Say hi\nplease").await;

    assert_eq!(thread.title, "Say hi");
    assert_eq!(thread.state, ThreadState::Running);
    let worktree = &thread.worktree;
    assert!(worktree.branch.starts_with("ferro/"), "{}", worktree.branch);
    assert_eq!(
        git(&worktree.path, &["branch", "--show-current"]),
        worktree.branch
    );
    assert_eq!(worktree.base, git(&project.path, &["rev-parse", "main"]));
    settled(&mut client, &thread, ThreadState::Idle).await;
    let ran_in = std::fs::read_to_string(worktree.path.join("ran-in")).expect("claude ran");
    assert_eq!(
        Path::new(ran_in.trim()),
        worktree.path.canonicalize().expect("the worktree exists")
    );

    client
        .result::<()>(
            "turn.send",
            json!({ "thread": thread.id, "prompt": "Again" }),
        )
        .await;
    settled(&mut client, &thread, ThreadState::Idle).await;

    assert_eq!(
        log(&mut client, &thread).await,
        [
            "started: Say hi\nplease",
            "reply: hi there",
            "ended completed",
            "started: Again",
            "reply: hi there",
            "ended completed",
        ]
    );
    let threads: Vec<Thread> = client.result("thread.list", Value::Null).await;
    assert_eq!(threads, [settled_copy(&threads[0], &thread)]);
}

/// `thread` as the list shows it once settled.
fn settled_copy(listed: &Thread, thread: &Thread) -> Thread {
    Thread {
        state: ThreadState::Idle,
        updated_at: listed.updated_at,
        ..thread.clone()
    }
}

#[tokio::test]
async fn a_turn_claude_cannot_take_fails_with_the_reason() {
    let (dir, home) = common::temp_home();
    let missing = dir.path().join("no-such-claude");
    let running = spawn(
        dir,
        home,
        Options {
            idle_timeout: LONG_IDLE,
            agents: [(Runtime::Claude, missing)].into(),
        },
    )
    .await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;

    let thread = create(&mut client, &project, "Say hi").await;

    assert_eq!(thread.state, ThreadState::Failed);
    let log = log(&mut client, &thread).await;
    assert_eq!(log.len(), 2, "{log:?}");
    assert!(
        log[1].starts_with("ended failed: starting Claude Code:"),
        "{log:?}"
    );
}

#[tokio::test]
async fn a_folder_outside_git_is_refused() {
    let running = daemon(None, LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;

    let response = client
        .call("project.add", json!({ "path": running.dir.path() }))
        .await;

    let ferro_protocol::Outcome::Error(error) = response.outcome else {
        panic!("expected an error, got {response:?}");
    };
    assert!(
        error.message.ends_with("isn't in a git repository"),
        "{error:?}"
    );
}

#[tokio::test]
async fn a_running_turn_keeps_the_daemon_up_with_no_client() {
    let running = daemon(Some(WORKS), SHORT_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let thread = create(&mut client, &project, "Work").await;
    assert_eq!(thread.state, ThreadState::Running);

    client.close().await;
    tokio::time::sleep(SHORT_IDLE * 5).await;

    assert!(!running.task.is_finished(), "the turn keeps the daemon up");
    let mut client = Client::connect(&running.home).await;
    client.result::<()>("daemon.shutdown", Value::Null).await;
    let (dir, home) = stopped(running).await;

    let running = spawn(
        dir,
        home,
        Options {
            idle_timeout: LONG_IDLE,
            agents: HashMap::new(),
        },
    )
    .await;
    let mut client = Client::connect(&running.home).await;
    let threads: Vec<Thread> = client.result("thread.list", Value::Null).await;
    assert_eq!(threads[0].state, ThreadState::Idle);
    assert_eq!(
        log(&mut client, &thread).await,
        [
            "started: Work",
            "ended interrupted: Ferro stopped while this was running."
        ]
    );
}

#[tokio::test]
async fn turns_a_crashed_daemon_left_running_end_when_it_restarts() {
    let running = daemon(Some(WORKS), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let thread = create(&mut client, &project, "Work").await;

    running.task.abort();
    let Running { dir, home, task } = running;
    assert!(task.await.expect_err("aborted").is_cancelled());

    let running = spawn(
        dir,
        home,
        Options {
            idle_timeout: LONG_IDLE,
            agents: HashMap::new(),
        },
    )
    .await;
    let mut client = Client::connect(&running.home).await;
    let threads: Vec<Thread> = client.result("thread.list", Value::Null).await;
    assert_eq!(threads[0].state, ThreadState::Idle);
    assert_eq!(
        log(&mut client, &thread).await,
        [
            "started: Work",
            "ended interrupted: Ferro stopped while this was running."
        ]
    );
}

/// Each changed file as `path status +added -removed`.
async fn changes(client: &mut Client, thread: &Thread, scope: Value) -> Vec<String> {
    let files: Vec<FileChange> = client
        .result(
            "changes.get",
            json!({ "thread": thread.id, "scope": scope }),
        )
        .await;
    files
        .iter()
        .map(|file| {
            let status = serde_json::to_value(file.status).expect("serializes");
            format!(
                "{} {} +{} -{}",
                file.path,
                status.as_str().expect("a name"),
                file.added,
                file.removed
            )
        })
        .collect()
}

async fn turns(client: &mut Client, thread: &Thread) -> Vec<TurnId> {
    let events: Vec<ThreadEvent> = client
        .result("thread.events", json!({ "thread": thread.id, "after": 0 }))
        .await;
    events
        .iter()
        .filter_map(|event| match event.body {
            EventBody::TurnStarted { turn, .. } => Some(turn),
            _ => None,
        })
        .collect()
}

#[tokio::test]
async fn changes_show_each_turn_what_is_uncommitted_and_the_whole_branch() {
    let running = daemon(Some(TAKES_NOTES), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let thread = create(&mut client, &project, "Take a note").await;
    settled(&mut client, &thread, ThreadState::Idle).await;
    let worktree = &thread.worktree.path;
    git(worktree, &["add", "notes.txt"]);
    git(
        worktree,
        &[
            "-c",
            "user.name=Ferro",
            "-c",
            "user.email=ferro@example.com",
            "-c",
            "commit.gpgsign=false",
            "commit",
            "--quiet",
            "-m",
            "notes",
        ],
    );

    client
        .result::<()>(
            "turn.send",
            json!({ "thread": thread.id, "prompt": "Another" }),
        )
        .await;
    settled(&mut client, &thread, ThreadState::Idle).await;
    let [first, second] = turns(&mut client, &thread).await[..] else {
        panic!("two turns");
    };

    assert_eq!(
        changes(
            &mut client,
            &thread,
            json!({ "type": "turn", "turn": first })
        )
        .await,
        ["notes.txt added +1 -0"]
    );
    assert_eq!(
        changes(
            &mut client,
            &thread,
            json!({ "type": "turn", "turn": second })
        )
        .await,
        ["notes.txt modified +1 -0"]
    );
    assert_eq!(
        changes(&mut client, &thread, json!({ "type": "uncommitted" })).await,
        ["notes.txt modified +1 -0"]
    );
    assert_eq!(
        changes(&mut client, &thread, json!({ "type": "branch" })).await,
        ["notes.txt added +2 -0"]
    );
    assert!(
        git(worktree, &["log", "--all", "--oneline"]).contains("Ferro snapshot"),
        "snapshots are kept under refs, off the branch"
    );
    assert_eq!(
        git(worktree, &["log", "--format=%s", "main..HEAD"]),
        "notes",
        "the branch holds only the user's commit"
    );
}
