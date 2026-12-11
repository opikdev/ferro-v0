mod common;

use std::fs;
use std::path::Path;
use std::time::Duration;

use ferro_protocol::{
    Gate, Outcome, Project, Runtime, Stage, Task, TaskStatus, Thread, ThreadId, ThreadState,
};
use ferrod::Options;
use serde_json::{Value, json};

use self::common::{
    Client, LONG_IDLE, Running, WAIT, add_project, create_goal, fake_claude, git, log, spawn,
    temp_home,
};

/// Plans with the reply in `planner-reply` beside it, noting each prompt in `planner-prompts`;
/// approves every review; writes the file each task names; and resolves a conflict by starting
/// over from main with both changes.
const AGENT: &str = r#"#!/bin/sh
here=$(dirname "$0")
case "$*" in
  *"--output-format text"*) echo 'feat: a task'; exit 0 ;;
  *"--permission-mode plan"*) role=reader ;;
  *) role=builder ;;
esac
while IFS= read -r line; do
  case "$line" in
    *'"type":"user"'*) ;;
    *) continue ;;
  esac
  echo '{"type":"system","subtype":"init","session_id":"s-1"}'
  if [ "$role" = reader ]; then
    case "$line" in
      *"You are the Planner"*)
        printf '%s\n' "$line" >> "$here/planner-prompts"
        cat "$here/planner-reply" ;;
      *) echo '{"type":"assistant","message":{"id":"r1","model":"m","content":[{"type":"text","text":"{\"approved\": true, \"summary\": \"Good.\", \"notes\": []}"}]}}' ;;
    esac
  else
    case "$line" in
      *"Write alpha.txt"*) echo a > alpha.txt ;;
      *"Write beta.txt"*) echo b > beta.txt ;;
      *"Write gamma.txt"*) test -f alpha.txt && echo g > gamma.txt ;;
      *"Write delta.txt"*) echo d > delta.txt ;;
      *"Write one"*) echo one > shared.txt ;;
      *"Write two"*) echo two > shared.txt ;;
      *"the two conflict"*) git reset --quiet --hard main; echo 'one two' > shared.txt ;;
    esac
    echo '{"type":"assistant","message":{"id":"b1","model":"m","content":[{"type":"text","text":"Done."}]}}'
  fi
  echo '{"type":"result","subtype":"success","is_error":false,"result":"ok","session_id":"s-1"}'
done
"#;

const POLL: Duration = Duration::from_millis(20);

/// A daemon whose Planner answers with `plan`.
async fn factory(plan: &Value) -> Running {
    let (dir, home) = temp_home();
    fake_claude(dir.path(), AGENT);
    let reply = json!({
        "type": "assistant",
        "message": { "id": "p1", "model": "m", "content": [{ "type": "text", "text": plan.to_string() }] },
    });
    fs::write(dir.path().join("planner-reply"), format!("{reply}\n")).expect("writes the plan");
    let options = options(dir.path());
    spawn(dir, home, options).await
}

fn options(dir: &Path) -> Options {
    Options {
        idle_timeout: LONG_IDLE,
        agents: [(Runtime::Claude, dir.join("claude"))].into(),
        gh: None,
        pr_poll: POLL,
        tool_program: None,
        user_home: None,
    }
}

/// Stops the daemon as a crash would, and starts it again on the same home.
async fn restart(running: Running) -> Running {
    running.task.abort();
    let Running { dir, home, task } = running;
    assert!(task.await.expect_err("aborted").is_cancelled());
    let options = options(dir.path());
    spawn(dir, home, options).await
}

fn three_files() -> Value {
    json!({
        "summary": "Three pieces.",
        "tasks": [
            { "title": "Add alpha", "prompt": "Write alpha.txt", "criteria": ["alpha.txt exists"] },
            { "title": "Add beta", "prompt": "Write beta.txt" },
            { "title": "Add gamma", "prompt": "Write gamma.txt", "after": [0] },
        ],
    })
}

/// The pieces of goals: every task but the goals' own.
async fn pieces(client: &mut Client) -> Vec<Task> {
    let tasks: Vec<Task> = client.result("task.list", Value::Null).await;
    tasks
        .into_iter()
        .filter(|task| task.parent.is_some())
        .collect()
}

async fn tasks_where(client: &mut Client, wanted: impl Fn(&[Task]) -> bool) -> Vec<Task> {
    tokio::time::timeout(WAIT, async {
        loop {
            let tasks = pieces(client).await;
            if wanted(&tasks) {
                return tasks;
            }
            tokio::time::sleep(POLL).await;
        }
    })
    .await
    .expect("the tasks get there in time")
}

async fn thread_where(
    client: &mut Client,
    id: &Thread,
    wanted: impl Fn(&Thread) -> bool,
) -> Thread {
    tokio::time::timeout(WAIT, async {
        loop {
            let threads: Vec<Thread> = client.result("thread.list", Value::Null).await;
            if let Some(thread) = threads.into_iter().find(|thread| thread.id == id.id)
                && wanted(&thread)
            {
                return thread;
            }
            tokio::time::sleep(POLL).await;
        }
    })
    .await
    .expect("the thread gets there in time")
}

fn titled<'a>(tasks: &'a [Task], title: &str) -> &'a Task {
    tasks
        .iter()
        .find(|task| task.title == title)
        .unwrap_or_else(|| panic!("a task {title}"))
}

fn started(tasks: &[Task], title: &str) -> bool {
    tasks
        .iter()
        .any(|task| task.title == title && task.status == TaskStatus::Started)
}

async fn thread_of(client: &mut Client, task: &Task) -> Thread {
    let id = task.thread.expect("a started task has a thread");
    let threads: Vec<Thread> = client.result("thread.list", Value::Null).await;
    threads
        .into_iter()
        .find(|thread| thread.id == id)
        .expect("the task's thread")
}

fn gated(gate: Gate) -> impl Fn(&Thread) -> bool {
    move |thread| {
        thread
            .line
            .as_ref()
            .is_some_and(|line| line.gate == Some(gate.clone()))
    }
}

fn landed(thread: &Thread) -> bool {
    thread
        .line
        .as_ref()
        .is_some_and(|line| line.stage == Stage::Done)
}

async fn ship(client: &mut Client, thread: &Thread) {
    thread_where(client, thread, gated(Gate::Ship)).await;
    client
        .result::<()>("line.ship", json!({ "thread": thread.id }))
        .await;
    thread_where(client, thread, gated(Gate::Merge)).await;
    client
        .result::<()>("line.merge", json!({ "thread": thread.id }))
        .await;
}

/// Ships and merges the thread once it waits to ship.
async fn land(client: &mut Client, thread: &Thread) -> Thread {
    ship(client, thread).await;
    thread_where(client, thread, landed).await
}

async fn planned(client: &mut Client, project: &Project, plan: &str, drafts: usize) -> Thread {
    let goal = create_goal(client, project, plan).await;
    thread_where(client, &goal, |goal| goal.state == ThreadState::NeedsYou).await;
    tasks_where(client, |tasks| tasks.len() == drafts).await;
    goal
}

fn refused(response: &ferro_protocol::Response) -> bool {
    matches!(response.outcome, Outcome::Error(_))
}

#[tokio::test]
async fn a_goal_splits_into_three_tasks_that_all_merge() {
    let running = factory(&three_files()).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;

    let goal = planned(&mut client, &project, "Add the three files", 3).await;
    assert_eq!(
        log(&mut client, &goal).await,
        [
            "started: Add the three files",
            "reply: Three pieces.",
            "ended completed"
        ]
    );
    let drafts = pieces(&mut client).await;
    let alpha = titled(&drafts, "Add alpha").clone();
    let shape: Vec<(&str, TaskStatus, usize)> = drafts
        .iter()
        .map(|task| (task.title.as_str(), task.status, task.blocked_by.len()))
        .collect();
    assert_eq!(
        shape,
        [
            ("Add alpha", TaskStatus::Triage, 0),
            ("Add beta", TaskStatus::Triage, 0),
            ("Add gamma", TaskStatus::Triage, 1),
        ]
    );
    assert_eq!(titled(&drafts, "Add gamma").blocked_by, [alpha.id]);

    client
        .result::<()>("goal.approveAll", json!({ "goal": goal.id }))
        .await;
    let tasks = tasks_where(&mut client, |tasks| {
        started(tasks, "Add alpha") && started(tasks, "Add beta")
    })
    .await;
    assert_eq!(titled(&tasks, "Add gamma").status, TaskStatus::Todo);
    thread_where(&mut client, &goal, |goal| goal.state == ThreadState::Idle).await;
    let alpha = thread_of(&mut client, titled(&tasks, "Add alpha")).await;
    let beta = thread_of(&mut client, titled(&tasks, "Add beta")).await;
    assert_eq!(alpha.goal, Some(goal.id));

    land(&mut client, &alpha).await;
    let tasks = tasks_where(&mut client, |tasks| started(tasks, "Add gamma")).await;
    let gamma = thread_of(&mut client, titled(&tasks, "Add gamma")).await;
    let alpha_merge = git(&project.path, &["rev-parse", "main"]);
    // Beta left main before alpha landed, so it catches up first.
    let beta = land(&mut client, &beta).await;
    assert_eq!(beta.worktree.base, alpha_merge);
    land(&mut client, &gamma).await;

    let done = tasks_where(&mut client, |tasks| {
        tasks.iter().all(|task| task.status == TaskStatus::Done)
    })
    .await;
    assert_eq!(done.len(), 3);
    let all: Vec<Task> = client.result("task.list", Value::Null).await;
    let parent = titled(&all, "Add the three files");
    assert_eq!(parent.thread, Some(goal.id));
    assert_eq!(
        parent.status,
        TaskStatus::Done,
        "a goal is done once its pieces are"
    );
    assert!(done.iter().all(|task| task.parent == Some(parent.id)));
    assert_eq!(
        all.iter().map(|task| task.number).collect::<Vec<_>>(),
        [1, 2, 3, 4]
    );

    assert_eq!(
        git(&project.path, &["log", "--format=%s", "-4"]),
        "feat: a task\nfeat: a task\nfeat: a task\nfirst"
    );
    for (file, text) in [
        ("alpha.txt", "a\n"),
        ("beta.txt", "b\n"),
        ("gamma.txt", "g\n"),
    ] {
        assert_eq!(
            fs::read_to_string(project.path.join(file)).expect("merged"),
            text
        );
    }
}

#[tokio::test]
async fn a_task_waiting_on_the_user_frees_its_slot() {
    let running = factory(&json!({
        "summary": "Three pieces.",
        "tasks": [
            { "title": "Add alpha", "prompt": "Write alpha.txt" },
            { "title": "Add beta", "prompt": "Write beta.txt" },
            { "title": "Add delta", "prompt": "Write delta.txt" },
        ],
    }))
    .await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let goal = planned(&mut client, &project, "Add the files", 3).await;

    client
        .result::<()>("goal.approveAll", json!({ "goal": goal.id }))
        .await;
    let tasks = tasks_where(&mut client, |tasks| started(tasks, "Add alpha")).await;
    let alpha = thread_of(&mut client, titled(&tasks, "Add alpha")).await;
    thread_where(&mut client, &alpha, gated(Gate::Ship)).await;

    tasks_where(&mut client, |tasks| {
        tasks.iter().all(|task| task.status == TaskStatus::Started)
    })
    .await;
}

#[tokio::test]
async fn work_waiting_on_the_user_still_waits_after_a_restart() {
    let running = factory(&three_files()).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let goal = planned(&mut client, &project, "Add the three files", 3).await;
    let drafts = pieces(&mut client).await;
    client
        .result::<()>(
            "task.approve",
            json!({ "task": titled(&drafts, "Add alpha").id }),
        )
        .await;
    let tasks = tasks_where(&mut client, |tasks| started(tasks, "Add alpha")).await;
    let alpha = thread_of(&mut client, titled(&tasks, "Add alpha")).await;
    thread_where(&mut client, &alpha, gated(Gate::Ship)).await;

    let running = restart(running).await;
    let mut client = Client::connect(&running.home).await;

    let goal = thread_where(&mut client, &goal, |_| true).await;
    assert_eq!(goal.state, ThreadState::NeedsYou, "its drafts still wait");
    let alpha = thread_where(&mut client, &alpha, |_| true).await;
    assert_eq!(alpha.state, ThreadState::NeedsYou);
    assert!(gated(Gate::Ship)(&alpha), "it still waits to ship");
    assert!(
        !log(&mut client, &alpha)
            .await
            .iter()
            .any(|line| line.starts_with("ended interrupted")),
        "its finished turn stays finished"
    );
}

#[tokio::test]
async fn planning_again_replaces_drafts_and_keeps_started_tasks() {
    let running = factory(&three_files()).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let goal = planned(&mut client, &project, "Add the three files", 3).await;
    let drafts = pieces(&mut client).await;
    let alpha = titled(&drafts, "Add alpha").clone();
    let gamma = titled(&drafts, "Add gamma").clone();

    let early = client.call("task.start", json!({ "task": gamma.id })).await;
    assert!(refused(&early), "gamma waits for alpha to merge");
    client
        .result::<()>("task.approve", json!({ "task": alpha.id }))
        .await;
    tasks_where(&mut client, |tasks| started(tasks, "Add alpha")).await;
    let discard = client
        .call("task.discard", json!({ "task": alpha.id }))
        .await;
    assert!(refused(&discard), "a started task stays");

    client
        .result::<()>(
            "turn.send",
            json!({ "thread": goal.id, "prompt": "Split beta in two" }),
        )
        .await;
    thread_where(&mut client, &goal, |goal| {
        goal.state == ThreadState::NeedsYou
    })
    .await;
    let tasks = tasks_where(&mut client, |tasks| tasks.len() == 4).await;

    assert_eq!(
        tasks
            .iter()
            .filter(|task| task.status == TaskStatus::Triage)
            .count(),
        3
    );
    assert!(tasks.iter().any(|task| task.id == alpha.id));
    assert!(tasks.iter().all(|task| task.id != gamma.id));
    let prompts =
        fs::read_to_string(running.dir.path().join("planner-prompts")).expect("the Planner ran");
    let again = prompts.lines().nth(1).expect("a second plan");
    assert!(again.contains("Split beta in two"), "{again}");
    assert!(again.contains("- Add alpha"), "{again}");
}

#[tokio::test]
async fn a_task_that_conflicts_with_one_merged_first_is_sent_back_to_resolve_it() {
    let running = factory(&json!({
        "summary": "Two pieces.",
        "tasks": [
            { "title": "Add one", "prompt": "Write one" },
            { "title": "Add two", "prompt": "Write two" },
        ],
    }))
    .await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let goal = planned(&mut client, &project, "Fill the shared file", 2).await;
    client
        .result::<()>("goal.approveAll", json!({ "goal": goal.id }))
        .await;
    let tasks = tasks_where(&mut client, |tasks| {
        started(tasks, "Add one") && started(tasks, "Add two")
    })
    .await;
    let one = thread_of(&mut client, titled(&tasks, "Add one")).await;
    let two = thread_of(&mut client, titled(&tasks, "Add two")).await;

    land(&mut client, &one).await;
    ship(&mut client, &two).await;
    land(&mut client, &two).await;

    let sent: Vec<String> = log(&mut client, &two)
        .await
        .into_iter()
        .filter(|line| line.starts_with("Conflict fix"))
        .collect();
    assert_eq!(
        sent,
        [
            "Conflict fix: main has moved on since this change started, and the two conflict. Run \
          `git rebase main`, resolve the conflicts so both changes keep working, then stop: Ferro \
          checks the result again."
        ]
    );
    assert_eq!(
        fs::read_to_string(project.path.join("shared.txt")).expect("merged"),
        "one two\n"
    );
}

#[tokio::test]
async fn deleting_a_goal_keeps_the_projects_checkout_and_its_tasks_threads() {
    let running = factory(&three_files()).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let goal = planned(&mut client, &project, "Add the three files", 3).await;
    client
        .result::<()>("goal.approveAll", json!({ "goal": goal.id }))
        .await;
    let tasks = tasks_where(&mut client, |tasks| started(tasks, "Add alpha")).await;
    let alpha = thread_of(&mut client, titled(&tasks, "Add alpha")).await;
    assert_eq!(
        goal.worktree.path, project.path,
        "a goal reads the project's own checkout"
    );

    client
        .result::<()>(
            "thread.delete",
            json!({ "thread": goal.id, "tasks": "keep" }),
        )
        .await;

    assert!(
        project.path.join(".git").exists(),
        "the project's checkout stays"
    );
    assert_eq!(
        Some(git(&project.path, &["branch", "--show-current"])),
        project.default_branch
    );
    let alpha = thread_where(&mut client, &alpha, |thread| thread.goal.is_none()).await;
    assert!(alpha.worktree.path.exists(), "a kept task's worktree stays");
    let threads: Vec<Thread> = client.result("thread.list", Value::Null).await;
    assert!(threads.iter().all(|thread| thread.id != goal.id));
    let left: Vec<Task> = client.result("task.list", Value::Null).await;
    let left: Vec<(&str, Option<ThreadId>)> = left
        .iter()
        .map(|task| (task.title.as_str(), task.parent.map(|_| goal.id)))
        .collect();
    assert_eq!(
        left,
        [("Add alpha", None)],
        "a kept thread keeps its task, on its own"
    );
}
