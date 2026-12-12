mod common;

use ferro_protocol::{Outcome, Project, Response, Task, TaskStatus, Thread, ThreadState};
use serde_json::{Value, json};

use self::common::{Client, LONG_IDLE, WAIT, add_project, daemon, log, settled};

/// Answers every turn at once, so a task that starts has a thread that goes idle.
const AGENT: &str = r#"#!/bin/sh
while IFS= read -r line; do
  echo '{"type":"system","subtype":"init","session_id":"s-1"}'
  echo '{"type":"result","subtype":"success","is_error":false,"result":"ok","session_id":"s-1"}'
done
"#;

/// Holds every turn open until it's told to stop.
const HOLDS: &str = r#"#!/bin/sh
while IFS= read -r line; do
  case "$line" in
    *'"subtype":"interrupt"'*)
      echo '{"type":"result","subtype":"error_during_execution","is_error":true,"session_id":"s-1"}'
      ;;
    *'"type":"user"'*)
      echo '{"type":"system","subtype":"init","session_id":"s-1"}'
      ;;
  esac
done
"#;

fn fields(title: &str) -> Value {
    json!({
        "title": title,
        "description": format!("Do {title}"),
        "criteria": [],
        "priority": "none",
        "parent": null,
        "blockedBy": [],
        "delegate": "you",
        "workflow": "ship",
        "provider": "claude",
        "model": null,
        "effort": null,
    })
}

async fn add(client: &mut Client, project: &Project, title: &str) -> Task {
    let mut task = fields(title);
    task["project"] = json!(project.id);
    task["status"] = json!("todo");
    client.result("task.create", task).await
}

/// Changes one field of a task, keeping the rest.
async fn edit(client: &mut Client, task: &Task, key: &str, value: Value) -> Response {
    let mut fields = fields(&task.title);
    fields["task"] = json!(task.id);
    fields["parent"] = json!(task.parent);
    fields["blockedBy"] = json!(task.blocked_by);
    fields[key] = value;
    client.call("task.edit", fields).await
}

async fn list(client: &mut Client) -> Vec<Task> {
    client.result("task.list", Value::Null).await
}

fn find(tasks: &[Task], id: &Task) -> Task {
    tasks
        .iter()
        .find(|task| task.id == id.id)
        .cloned()
        .expect("the task is listed")
}

/// Waits until the scheduler starts `task`.
async fn started(client: &mut Client, task: &Task) -> Task {
    tokio::time::timeout(WAIT, async {
        loop {
            let found = find(&list(client).await, task);
            if found.status == TaskStatus::Started {
                return found;
            }
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
    })
    .await
    .expect("the task starts in time")
}

/// A Todo task for an agent, which the scheduler starts.
async fn queued(client: &mut Client, project: &Project, title: &str) -> Task {
    let mut task = fields(title);
    task["project"] = json!(project.id);
    task["status"] = json!("todo");
    task["delegate"] = json!("agent");
    client.result("task.create", task).await
}

fn refused(response: &Response) -> bool {
    matches!(response.outcome, Outcome::Error(_))
}

#[tokio::test]
async fn tasks_are_numbered_ordered_and_kept_honest() {
    let running = daemon(None, LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;

    let first = add(&mut client, &project, "First").await;
    let second = add(&mut client, &project, "Second").await;
    assert_eq!((first.number, second.number), (1, 2));
    assert!(first.rank < second.rank);

    let waits = edit(&mut client, &second, "blockedBy", json!([first.id])).await;
    assert!(!refused(&waits));
    let second = find(&list(&mut client).await, &second);
    let loop_back = edit(&mut client, &first, "blockedBy", json!([second.id])).await;
    assert!(refused(&loop_back), "a task can't wait for itself");
    let itself = edit(&mut client, &first, "parent", json!(first.id)).await;
    assert!(refused(&itself), "a task can't be its own parent");

    let child = edit(&mut client, &second, "parent", json!(first.id)).await;
    assert!(!refused(&child));
    let third = add(&mut client, &project, "Third").await;
    let grandchild = edit(&mut client, &third, "parent", json!(second.id)).await;
    assert!(refused(&grandchild), "only one level of parents");
    let first_under = edit(&mut client, &first, "parent", json!(third.id)).await;
    assert!(refused(&first_under), "a parent can't become a child");

    client
        .result::<()>("task.move", json!({ "task": third.id, "before": first.id }))
        .await;
    let tasks = list(&mut client).await;
    assert!(find(&tasks, &third).rank < find(&tasks, &first).rank);

    let started = client
        .call(
            "task.setStatus",
            json!({ "task": first.id, "status": "started" }),
        )
        .await;
    assert!(refused(&started), "only an agent starts a task");
    let triage = add_with(&mut client, &project, "Fourth", "triage").await;
    assert!(refused(&triage), "a new task skips triage");

    client
        .result::<Task>(
            "task.setStatus",
            json!({ "task": second.id, "status": "done" }),
        )
        .await;
    let tasks = list(&mut client).await;
    assert_eq!(find(&tasks, &second).status, TaskStatus::Done);
    assert_eq!(
        find(&tasks, &first).status,
        TaskStatus::Done,
        "a parent is done when its last child is"
    );
    assert_eq!(
        find(&tasks, &third).status,
        TaskStatus::Todo,
        "yours: nothing starts it"
    );
}

async fn add_with(client: &mut Client, project: &Project, title: &str, status: &str) -> Response {
    let mut task = fields(title);
    task["project"] = json!(project.id);
    task["status"] = json!(status);
    client.call("task.create", task).await
}

#[tokio::test]
async fn an_agents_task_starts_once_its_blocker_is_closed() {
    let running = daemon(Some(AGENT), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;

    let blocker = add(&mut client, &project, "Blocker").await;
    let mut task = fields("Waiting");
    task["project"] = json!(project.id);
    task["status"] = json!("todo");
    task["delegate"] = json!("agent");
    task["blockedBy"] = json!([blocker.id]);
    let waiting: Task = client.result("task.create", task).await;
    assert_eq!(waiting.status, TaskStatus::Todo);

    client
        .result::<Task>(
            "task.setStatus",
            json!({ "task": blocker.id, "status": "canceled" }),
        )
        .await;
    let started = started(&mut client, &waiting).await;
    let threads: Vec<Thread> = client.result("thread.list", Value::Null).await;
    let thread = threads
        .iter()
        .find(|thread| Some(thread.id) == started.thread)
        .expect("its thread is listed");
    assert_eq!(thread.title, "Waiting");
    assert_eq!(thread.goal, None);
    assert!(thread.line.is_some(), "it runs down its workflow");
    assert_ne!(thread.state, ThreadState::Failed);

    let edited = edit(&mut client, &started, "title", json!("Renamed")).await;
    assert!(refused(&edited), "a started task is its thread's now");
}

#[tokio::test]
async fn closing_a_task_stops_its_agent() {
    let running = daemon(Some(HOLDS), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;

    let task = queued(&mut client, &project, "Long job").await;
    let task = started(&mut client, &task).await;
    let threads: Vec<Thread> = client.result("thread.list", Value::Null).await;
    let thread = threads
        .into_iter()
        .find(|thread| Some(thread.id) == task.thread)
        .expect("its thread is listed");
    settled(&mut client, &thread, ThreadState::Running).await;

    client
        .result::<Task>(
            "task.setStatus",
            json!({ "task": task.id, "status": "canceled" }),
        )
        .await;
    tokio::time::timeout(WAIT, async {
        while !log(&mut client, &thread)
            .await
            .iter()
            .any(|line| line.starts_with("ended interrupted"))
        {
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
    })
    .await
    .expect("the agent's turn is stopped");
}
