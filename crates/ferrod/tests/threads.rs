mod common;

use std::path::Path;

use ferro_protocol::{
    Ask, BranchCommit, Branches, EventBody, FileChange, FileSides, Project, Provider, RevertUndo,
    Thread, ThreadEvent, ThreadState, TurnId,
};
use ferrod::Options;
use serde_json::{Value, json};

use self::common::{
    Client, LONG_IDLE, Running, SHORT_IDLE, WAIT, add_project, create, daemon, git, log, settled,
    spawn, stopped,
};

/// Answers `initialize` with its commands, noting the folder of each start in `starts`.
const OFFERS: &str = r#"#!/bin/sh
pwd >> "$(dirname "$0")/starts"
while IFS= read -r line; do
  case "$line" in
    *'"initialize"'*)
      echo '{"type":"control_response","response":{"subtype":"success","request_id":"x","response":{"models":[],"commands":[{"name":"review","description":"Review the diff","argumentHint":"[pr]"},{"name":"clear","description":"Start over","argumentHint":""}]}}}'
      ;;
  esac
done
"#;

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

/// Asks to run the migrations, then finishes once answered.
const ASKS: &str = r#"#!/bin/sh
while IFS= read -r line; do
  case "$line" in
    *'"control_response"'*)
      echo '{"type":"result","subtype":"success","is_error":false,"result":"done","session_id":"s-1"}'
      ;;
    *'"type":"user"'*)
      echo '{"type":"system","subtype":"init","session_id":"s-1"}'
      echo '{"type":"control_request","request_id":"r-1","request":{"subtype":"can_use_tool","tool_name":"Bash","input":{"command":"pnpm db:migrate","description":"Run the migrations"}}}'
      ;;
  esac
done
"#;

/// Replies on a named model and reports what the turn cost.
const COSTS: &str = r#"#!/bin/sh
while IFS= read -r line; do
  case "$line" in
    *'"type":"user"'*)
      echo '{"type":"system","subtype":"init","session_id":"s-1"}'
      echo '{"type":"assistant","message":{"id":"m1","model":"claude-opus-5-5","content":[{"type":"text","text":"done"}]}}'
      echo '{"type":"result","subtype":"success","is_error":false,"result":"done","session_id":"s-1","total_cost_usd":0.04}'
      ;;
  esac
done
"#;

/// Notes each message in the worktree, and what it heard beside it, then replies.
const HEARS: &str = r#"#!/bin/sh
while IFS= read -r line; do
  case "$line" in
    *'"type":"user"'*)
      echo note >> notes.txt
      printf '%s\n' "$line" >> ../heard
      echo '{"type":"system","subtype":"init","session_id":"s-1"}'
      echo '{"type":"assistant","message":{"id":"m1","model":"claude-sonnet-5-5","content":[{"type":"text","text":"noted"}]}}'
      echo '{"type":"result","subtype":"success","is_error":false,"result":"noted","session_id":"s-1"}'
      ;;
  esac
done
"#;

/// Names the work when asked one-off: vaguely until it sees the agent's reply, unless the message
/// says what to do. Otherwise replies like `REPLIES`.
const NAMES: &str = r#"#!/bin/sh
case "$*" in
  *"--no-session-persistence"*"<reply>"*)
    echo '{"title": "Greet the user", "branch": "greet-user"}'; exit 0 ;;
  *"--no-session-persistence"*"Say hi"*)
    echo 'Sure: {"title": "Say hello back", "branch": "Say Hello!"}'; exit 0 ;;
  *"--no-session-persistence"*)
    echo '{"title": "", "vague": true}'; exit 0 ;;
esac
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

/// Like `HEARS`, and notes beside the worktrees how each session started.
const HEARS_ARGS: &str = r#"#!/bin/sh
case "$*" in *--no-session-persistence*) exit 1 ;; esac
echo "$*" >> ../args
while IFS= read -r line; do
  case "$line" in
    *'"type":"user"'*)
      echo note >> notes.txt
      printf '%s\n' "$line" >> ../heard
      echo '{"type":"system","subtype":"init","session_id":"s-1"}'
      echo '{"type":"assistant","message":{"id":"m1","model":"claude-sonnet-5-5","content":[{"type":"text","text":"noted"}]}}'
      echo '{"type":"result","subtype":"success","is_error":false,"result":"noted","session_id":"s-1"}'
      ;;
  esac
done
"#;

/// Takes a message and works on it until stopped.
const WORKS: &str = r"#!/bin/sh
while IFS= read -r line; do :; done
";

#[tokio::test]
async fn a_thread_runs_claude_in_its_own_worktree_and_logs_each_turn() {
    let running = daemon(Some(REPLIES), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    assert_eq!(
        (project.name.as_str(), project.default_branch.as_deref()),
        ("repo", Some("main"))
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
    assert_eq!(worktree.target, "main");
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
async fn a_task_starts_from_the_branch_picked_and_goes_back_into_it() {
    let running = daemon(Some(REPLIES), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    git(&project.path, &["switch", "--quiet", "-c", "release"]);
    git(
        &project.path,
        &["commit", "--quiet", "--allow-empty", "-m", "on release"],
    );
    git(&project.path, &["switch", "--quiet", "main"]);

    let thread: Thread = client
        .result(
            "thread.create",
            json!({ "project": project.id, "prompt": "Fix it", "provider": "claude", "model": null, "effort": null, "workflow": null, "kind": "task", "workIn": "worktree", "from": "release" }),
        )
        .await;

    assert_eq!(
        thread.worktree.base,
        git(&project.path, &["rev-parse", "release"])
    );
    assert_eq!(thread.worktree.target, "release");
    settled(&mut client, &thread, ThreadState::Idle).await;
    let listed: Branches = client
        .result("project.branches", json!({ "project": project.id }))
        .await;
    // Commits in the same second tie, so only the default's place is fixed.
    let mut names: Vec<(&str, bool, bool)> = listed
        .branches
        .iter()
        .map(|branch| {
            (
                branch.name.as_str(),
                branch.current,
                branch.thread == Some(thread.id),
            )
        })
        .collect();
    names[1..].sort_unstable();
    assert_eq!(
        names,
        [
            ("main", true, false),
            (thread.worktree.branch.as_str(), false, true),
            ("release", false, false)
        ],
        "default first, an open thread's own marked as its"
    );

    let on_login: Thread = client
        .result(
            "thread.create",
            json!({ "project": project.id, "prompt": "Name it", "provider": "claude", "model": null, "effort": null, "workflow": null, "kind": "task", "workIn": "worktree", "from": null, "branchName": "fix/login" }),
        )
        .await;
    assert_eq!(on_login.worktree.branch, "fix/login");
    settled(&mut client, &on_login, ThreadState::Idle).await;
    let listed: Branches = client
        .result("project.branches", json!({ "project": project.id }))
        .await;
    let login = listed
        .branches
        .iter()
        .find(|branch| branch.name == "fix/login")
        .expect("the named branch is listed");
    assert_eq!(login.thread, Some(on_login.id), "marked as its thread's");
    assert_eq!((login.ahead, login.behind), (Some(0), Some(0)));
    let taken = client
        .call(
            "thread.create",
            json!({ "project": project.id, "prompt": "Again", "provider": "claude", "model": null, "effort": null, "workflow": null, "kind": "task", "workIn": "worktree", "from": null, "branchName": "fix/login" }),
        )
        .await;
    let ferro_protocol::Outcome::Error(refused) = taken.outcome else {
        panic!("a taken name is refused");
    };
    assert!(
        refused.message.contains("pick it to start from it"),
        "says why: {}",
        refused.message
    );

    std::fs::write(project.path.join("notes.md"), "new\n").expect("a new file");
    let files: Vec<ferro_protocol::WorktreeFile> = client
        .result("project.files", json!({ "project": project.id }))
        .await;
    let listed: Vec<(&str, bool)> = files
        .iter()
        .map(|file| (file.path.as_str(), file.status.is_some()))
        .collect();
    assert_eq!(listed, [("README.md", false), ("notes.md", true)]);
}

#[tokio::test]
async fn a_thread_in_the_checkout_switches_its_branch_and_keeps_it_to_itself() {
    let running = daemon(Some(REPLIES), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    git(&project.path, &["branch", "release"]);
    let in_checkout = |prompt: &str, workflow: Option<&str>| json!({ "project": project.id, "prompt": prompt, "provider": "claude", "model": null, "effort": null, "workflow": workflow, "kind": "task", "workIn": "checkout", "from": "release" });

    std::fs::write(project.path.join("draft.txt"), "mine\n").expect("an edit");
    let dirty = client
        .call("thread.create", in_checkout("Say hi", None))
        .await;
    assert_eq!(
        refusal(dirty),
        "the checkout has uncommitted changes; commit or stash them before switching to release"
    );
    assert_eq!(git(&project.path, &["branch", "--show-current"]), "main");
    std::fs::remove_file(project.path.join("draft.txt")).expect("the edit goes");

    let with_line = client
        .call("thread.create", in_checkout("Say hi", Some("quickFix")))
        .await;
    assert_eq!(
        refusal(with_line),
        "a thread in the checkout has no workflow; use a new worktree for one"
    );

    let thread: Thread = client
        .result("thread.create", in_checkout("Say hi", None))
        .await;
    assert_eq!(thread.worktree.path, project.path);
    assert_eq!(
        (
            thread.worktree.branch.as_str(),
            thread.worktree.target.as_str()
        ),
        ("release", "release")
    );
    assert_eq!(git(&project.path, &["branch", "--show-current"]), "release");
    settled(&mut client, &thread, ThreadState::Idle).await;

    let second = client
        .call("thread.create", in_checkout("Again", None))
        .await;
    assert_eq!(
        refusal(second),
        "“Say hi” is already working in the checkout; archive it, or use a new worktree"
    );

    client
        .result::<Thread>("thread.archive", json!({ "thread": thread.id }))
        .await;
    let other: Thread = client
        .result("thread.create", in_checkout("Again", None))
        .await;
    let restore = client
        .call("thread.unarchive", json!({ "thread": thread.id }))
        .await;
    assert_eq!(
        refusal(restore),
        "“Again” is already working in the checkout; archive it, or use a new worktree"
    );
    settled(&mut client, &other, ThreadState::Idle).await;

    client
        .result::<()>(
            "thread.delete",
            json!({ "thread": thread.id, "tasks": null }),
        )
        .await;
    assert!(
        project.path.join("README.md").exists(),
        "the checkout stays"
    );
    assert_eq!(git(&project.path, &["branch", "--show-current"]), "release");
}

/// The message a request was refused with.
fn refusal(response: ferro_protocol::Response) -> String {
    let ferro_protocol::Outcome::Error(error) = response.outcome else {
        panic!("expected an error, got {response:?}");
    };
    error.message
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
            providers: [(Provider::Claude, missing)].into(),
            ..Options::default()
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
async fn a_folder_outside_git_is_a_project_whose_threads_work_in_it() {
    let running = daemon(Some(REPLIES), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let folder = running.dir.path().join("notes");
    for file in [
        "todo.md",
        "drafts/a.md",
        ".hidden",
        "node_modules/left/out.js",
    ] {
        let path = folder.join(file);
        std::fs::create_dir_all(path.parent().expect("a parent")).expect("a folder");
        std::fs::write(path, "hi\n").expect("a file");
    }

    let project: Project = client
        .result("project.add", json!({ "path": folder }))
        .await;
    assert_eq!(
        (project.name.as_str(), project.default_branch.as_deref()),
        ("notes", None)
    );
    assert_eq!(project.path, folder.canonicalize().expect("the folder"));

    let ask = |kind: &str, work_in: &str, workflow: Option<&str>| json!({ "project": project.id, "prompt": "Tidy up", "provider": "claude", "model": null, "effort": null, "workflow": workflow, "kind": kind, "workIn": work_in, "from": null });
    for refused in [
        ask("task", "worktree", None),
        ask("task", "checkout", Some("quickFix")),
        ask("goal", "checkout", None),
    ] {
        assert_eq!(
            refusal(client.call("thread.create", refused).await),
            "the project isn't a git repository, so a thread works in its folder, with no branch, \
             workflow or goal"
        );
    }

    let thread: Thread = client
        .result("thread.create", ask("task", "checkout", None))
        .await;
    assert_eq!(thread.worktree.path, project.path);
    settled(&mut client, &thread, ThreadState::Idle).await;
    assert_eq!(
        log(&mut client, &thread).await,
        ["started: Tidy up", "reply: hi there", "ended completed"]
    );
    assert_eq!(
        refusal(
            client
                .call("thread.create", ask("task", "checkout", None))
                .await
        ),
        "“Tidy up” is already working in the folder; archive it first"
    );
    let listed: Vec<ferro_protocol::WorktreeFile> = client
        .result("files.list", json!({ "thread": thread.id }))
        .await;
    let paths: Vec<&str> = listed.iter().map(|file| file.path.as_str()).collect();
    assert_eq!(paths, ["drafts/a.md", "ran-in", "todo.md"]);
    let in_folder: Vec<ferro_protocol::WorktreeFile> = client
        .result("project.files", json!({ "project": project.id }))
        .await;
    assert_eq!(in_folder, listed, "a plain folder is its own worktree");
    let listed: Branches = client
        .result("project.branches", json!({ "project": project.id }))
        .await;
    assert_eq!(listed.branches, []);
    let diff = client
        .call(
            "changes.get",
            json!({ "thread": thread.id, "scope": { "type": "branch" } }),
        )
        .await;
    assert!(refusal(diff).starts_with("the project isn't a git repository"));

    let missing = client
        .call("project.add", json!({ "path": folder.join("nope") }))
        .await;
    assert!(refusal(missing).ends_with("nope isn't a folder"));
}

#[tokio::test]
async fn a_thread_with_no_project_gets_a_folder_of_its_own_under_ferro() {
    let (dir, home) = common::temp_home();
    let user_home = dir.path().join("me");
    let claude = common::fake_claude(dir.path(), REPLIES);
    let running = spawn(
        dir,
        home,
        Options {
            idle_timeout: LONG_IDLE,
            providers: [(Provider::Claude, claude)].into_iter().collect(),
            user_home: Some(user_home.clone()),
            ..Options::default()
        },
    )
    .await;
    let mut client = Client::connect(&running.home).await;
    let ask = |prompt: &str| json!({ "project": null, "prompt": prompt, "provider": "claude", "model": null, "effort": null, "workflow": null, "kind": "task", "workIn": "checkout", "from": null });

    let first: Thread = client.result("thread.create", ask("Make a logo")).await;
    settled(&mut client, &first, ThreadState::Idle).await;
    assert_eq!(
        log(&mut client, &first).await,
        ["started: Make a logo", "reply: hi there", "ended completed"]
    );
    let second: Thread = client.result("thread.create", ask("Make a logo")).await;
    settled(&mut client, &second, ThreadState::Idle).await;
    let root = user_home.join("Ferro");
    assert_eq!(first.worktree.path, root.join("make-a-logo"));
    assert_eq!(second.worktree.path, root.join("make-a-logo-2"));
    assert_eq!(first.project, second.project, "both are in No project");

    let projects: Vec<Project> = client.result("project.list", Value::Null).await;
    let scratch: Vec<(&str, bool)> = projects
        .iter()
        .map(|project| (project.name.as_str(), project.scratch))
        .collect();
    assert_eq!(scratch, [("No project", true)]);

    let workflow = json!({ "project": null, "prompt": "Ship it", "provider": "claude", "model": null, "effort": null, "workflow": "quickFix", "kind": "task", "workIn": "checkout", "from": null });
    assert!(
        refusal(client.call("thread.create", workflow).await)
            .starts_with("the project isn't a git repository")
    );

    let _: Value = client
        .result(
            "thread.delete",
            json!({ "thread": second.id, "tasks": null }),
        )
        .await;
    assert!(
        root.join("make-a-logo-2").is_dir(),
        "what the agent made stays with the user"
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
            ..Options::default()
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

    let Running { dir, home, task } = running;
    task.crash().await;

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

    let notes = worktree.join("notes.txt");
    let text = std::fs::read_to_string(&notes).expect("notes");
    std::fs::write(&notes, text.replace('\n', "  \n")).expect("writes");
    assert_eq!(
        changes(&mut client, &thread, json!({ "type": "uncommitted" })).await,
        ["notes.txt modified +2 -1"]
    );
    let files: Vec<FileChange> = client
        .result(
            "changes.get",
            json!({ "thread": thread.id, "scope": { "type": "uncommitted" }, "ignoreWhitespace": true }),
        )
        .await;
    assert_eq!(
        files
            .iter()
            .map(|file| (file.added, file.removed))
            .collect::<Vec<_>>(),
        [(1, 0)],
        "a line whose only change is trailing spaces is left out"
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

/// Commits the notes the fake agent took, as `author`.
fn commit_notes(worktree: &Path, author: &str) {
    git(worktree, &["add", "notes.txt"]);
    git(
        worktree,
        &[
            "-c",
            &format!("user.name={author}"),
            "-c",
            "user.email=notes@example.com",
            "-c",
            "commit.gpgsign=false",
            "commit",
            "--quiet",
            "-m",
            "notes",
        ],
    );
}

#[tokio::test]
async fn review_narrows_to_a_commit_shows_whole_files_and_reverts_with_undo() {
    let running = daemon(Some(TAKES_NOTES), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let thread = create(&mut client, &project, "Take a note").await;
    settled(&mut client, &thread, ThreadState::Idle).await;
    let worktree = &thread.worktree.path;
    commit_notes(worktree, "Ada");
    client
        .result::<()>(
            "turn.send",
            json!({ "thread": thread.id, "prompt": "Another" }),
        )
        .await;
    settled(&mut client, &thread, ThreadState::Idle).await;

    let commits: Vec<BranchCommit> = client
        .result("changes.commits", json!({ "thread": thread.id }))
        .await;
    let [commit] = &commits[..] else {
        panic!("one commit on the branch: {commits:?}");
    };
    assert_eq!(
        (
            commit.subject.as_str(),
            commit.author.as_str(),
            commit.added,
            commit.removed
        ),
        ("notes", "Ada", 1, 0)
    );
    assert_eq!(
        changes(
            &mut client,
            &thread,
            json!({ "type": "commits", "first": commit.sha, "last": commit.sha })
        )
        .await,
        ["notes.txt added +1 -0"]
    );
    let refused = client
        .call(
            "changes.get",
            json!({ "thread": thread.id, "scope": { "type": "commits", "first": "--all", "last": "--all" } }),
        )
        .await;
    assert!(refusal(refused).contains("no commit"));

    let sides: FileSides = client
        .result(
            "changes.sides",
            json!({ "thread": thread.id, "scope": { "type": "uncommitted" }, "path": "notes.txt", "oldPath": null }),
        )
        .await;
    assert_eq!(
        (sides.old.as_deref(), sides.new.as_deref()),
        (Some("note\n"), Some("note\nnote\n"))
    );

    let undo: RevertUndo = client
        .result(
            "changes.revert",
            json!({ "thread": thread.id, "path": "notes.txt", "hunk": null }),
        )
        .await;
    assert_eq!(
        changes(&mut client, &thread, json!({ "type": "uncommitted" })).await,
        Vec::<String>::new()
    );
    client.result::<()>("changes.undo", json!(undo)).await;
    assert_eq!(
        changes(&mut client, &thread, json!({ "type": "uncommitted" })).await,
        ["notes.txt modified +1 -0"]
    );
    assert_eq!(
        git(worktree, &["status", "--porcelain"]),
        "M notes.txt",
        "undo leaves the index as it was"
    );

    client
        .result::<RevertUndo>(
            "changes.revert",
            json!({ "thread": thread.id, "path": "notes.txt", "hunk": 0 }),
        )
        .await;
    assert_eq!(
        changes(&mut client, &thread, json!({ "type": "uncommitted" })).await,
        Vec::<String>::new()
    );
}

#[tokio::test]
async fn a_waiting_thread_says_what_it_asks_until_answered() {
    let running = daemon(Some(ASKS), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let thread = create(&mut client, &project, "Migrate").await;

    let waiting = settled(&mut client, &thread, ThreadState::NeedsYou).await;
    assert_eq!(
        waiting.asks,
        Some(Ask::Approval {
            request: "r-1".into(),
            summary: "Run the migrations".into(),
            detail: Some("pnpm db:migrate".into()),
        })
    );
    let listed: Vec<Thread> = client.result("thread.list", Value::Null).await;
    assert_eq!(listed[0].asks, waiting.asks, "the list says it too");

    client
        .result::<Value>(
            "request.answer",
            json!({ "thread": thread.id, "request": "r-1", "answer": { "type": "allow" } }),
        )
        .await;
    let answered = settled(&mut client, &thread, ThreadState::Idle).await;
    assert_eq!(answered.asks, None);
}

#[tokio::test]
async fn a_finished_turn_says_how_long_it_took_what_it_cost_and_which_model_answered() {
    let running = daemon(Some(COSTS), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let thread = create(&mut client, &project, "Do it").await;
    settled(&mut client, &thread, ThreadState::Idle).await;

    let events: Vec<ThreadEvent> = client
        .result("thread.events", json!({ "thread": thread.id, "after": 0 }))
        .await;
    let ended = events.iter().find_map(|event| match &event.body {
        EventBody::TurnEnded {
            duration_ms,
            cost_micros,
            model,
            ..
        } => Some((duration_ms.is_some(), *cost_micros, model.clone())),
        _ => None,
    });
    assert_eq!(
        ended,
        Some((true, Some(40_000), Some("claude-opus-5-5".to_owned())))
    );
}

#[tokio::test]
async fn rewinding_takes_back_the_turns_files_and_the_next_session_hears_what_was_kept() {
    let running = daemon(Some(HEARS), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let thread = create(&mut client, &project, "First").await;
    settled(&mut client, &thread, ThreadState::Idle).await;
    client
        .result::<()>(
            "turn.send",
            json!({ "thread": thread.id, "prompt": "Second" }),
        )
        .await;
    settled(&mut client, &thread, ThreadState::Idle).await;
    let [_, second] = turns(&mut client, &thread).await[..] else {
        panic!("two turns");
    };
    let notes = thread.worktree.path.join("notes.txt");
    assert_eq!(
        std::fs::read_to_string(&notes).expect("notes"),
        "note\nnote\n"
    );

    let _: Thread = client
        .result(
            "turn.rewind",
            json!({ "thread": thread.id, "turn": second }),
        )
        .await;

    assert_eq!(std::fs::read_to_string(&notes).expect("notes"), "note\n");
    assert_eq!(
        log(&mut client, &thread).await.last().map(String::as_str),
        Some("rewound")
    );
    client
        .result::<()>(
            "turn.send",
            json!({ "thread": thread.id, "prompt": "Third" }),
        )
        .await;
    // Past the rewind's own updates, which were idle too.
    settled(&mut client, &thread, ThreadState::Running).await;
    settled(&mut client, &thread, ThreadState::Idle).await;
    let heard =
        std::fs::read_to_string(thread.worktree.path.with_file_name("heard")).expect("heard");
    let last = heard.lines().last().expect("a message");
    assert!(
        last.contains("User: First") && last.contains("You: noted"),
        "{last}"
    );
    assert!(last.contains("Third") && !last.contains("Second"), "{last}");
}

#[tokio::test]
async fn a_projects_commands_come_from_its_folder_and_are_kept_a_while() {
    let running = daemon(Some(OFFERS), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;

    for _ in 0..2 {
        let commands: Vec<ferro_protocol::AgentCommand> = client
            .result(
                "project.commands",
                json!({ "project": project.id, "provider": "claude" }),
            )
            .await;
        let listed: Vec<(&str, Option<&str>, &str)> = commands
            .iter()
            .map(|command| {
                (
                    command.name.as_str(),
                    command.hint.as_deref(),
                    command.text.as_str(),
                )
            })
            .collect();
        assert_eq!(
            listed,
            [("review", Some("[pr]"), "/review")],
            "what Ferro controls itself is left out"
        );
    }
    let starts = std::fs::read_to_string(running.dir.path().join("starts")).expect("starts");
    let starts: Vec<&Path> = starts.lines().map(Path::new).collect();
    assert_eq!(
        starts,
        [project.path.as_path()],
        "listed once, in the project"
    );
}

/// The thread, once its title is no longer `from`, within `WAIT`.
async fn renamed(client: &mut Client, thread: &Thread, from: &str) -> Thread {
    let deadline = tokio::time::Instant::now() + WAIT;
    loop {
        let threads: Vec<Thread> = client.result("thread.list", Value::Null).await;
        let now = threads
            .into_iter()
            .find(|each| each.id == thread.id)
            .expect("the thread is listed");
        if now.title != from {
            return now;
        }
        assert!(
            tokio::time::Instant::now() < deadline,
            "the thread kept the title {from:?}"
        );
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
}

#[tokio::test]
async fn a_small_model_names_the_thread_and_its_branch() {
    let running = daemon(Some(NAMES), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;

    let thread = create(&mut client, &project, "Say hi\nplease").await;
    let named = renamed(&mut client, &thread, "Say hi").await;

    assert_eq!(named.title, "Say hello back");
    // The branch is renamed just after the title.
    let deadline = tokio::time::Instant::now() + WAIT;
    let now = loop {
        let threads: Vec<Thread> = client.result("thread.list", Value::Null).await;
        let now = threads
            .into_iter()
            .find(|each| each.id == thread.id)
            .expect("listed");
        if now.worktree.branch != thread.worktree.branch || tokio::time::Instant::now() > deadline {
            break now;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    };
    assert_eq!(now.worktree.branch, "ferro/say-hello");
    assert_eq!(
        git(&now.worktree.path, &["branch", "--show-current"]),
        "ferro/say-hello"
    );
}

#[tokio::test]
async fn a_vague_message_is_named_from_the_agents_first_reply() {
    let running = daemon(Some(NAMES), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;

    let thread = create(&mut client, &project, "hey").await;
    let named = renamed(&mut client, &thread, "hey").await;

    assert_eq!(named.title, "Greet the user");
}

#[tokio::test]
async fn a_name_the_user_gave_is_kept() {
    let running = daemon(Some(NAMES), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;

    let thread = create(&mut client, &project, "hey").await;
    let _: Thread = client
        .result(
            "thread.rename",
            json!({ "thread": thread.id, "title": "My own name" }),
        )
        .await;
    settled(&mut client, &thread, ThreadState::Idle).await;
    tokio::time::sleep(std::time::Duration::from_millis(500)).await;

    let threads: Vec<Thread> = client.result("thread.list", Value::Null).await;
    let now = threads
        .iter()
        .find(|each| each.id == thread.id)
        .expect("listed");
    assert_eq!(now.title, "My own name");
    assert!(now.worktree.branch.starts_with("ferro/"));
    assert_ne!(now.worktree.branch, "ferro/greet-user");
}

async fn fork(client: &mut Client, thread: &Thread, turn: TurnId) -> Thread {
    client
        .result("turn.fork", json!({ "thread": thread.id, "turn": turn }))
        .await
}

async fn say(client: &mut Client, thread: &Thread, prompt: &str) {
    client
        .result::<()>(
            "turn.send",
            json!({ "thread": thread.id, "prompt": prompt }),
        )
        .await;
    settled(client, thread, ThreadState::Running).await;
    settled(client, thread, ThreadState::Idle).await;
}

/// The last line `name` beside the worktrees has.
fn last_line(thread: &Thread, name: &str) -> String {
    let text = std::fs::read_to_string(thread.worktree.path.with_file_name(name)).expect(name);
    text.lines().last().expect("a line").to_owned()
}

#[tokio::test]
async fn a_fork_from_an_earlier_turn_has_its_files_and_conversation_on_a_branch_of_its_own() {
    let running = daemon(Some(HEARS_ARGS), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let thread = create(&mut client, &project, "First").await;
    settled(&mut client, &thread, ThreadState::Idle).await;
    say(&mut client, &thread, "Second").await;
    let [first, _] = turns(&mut client, &thread).await[..] else {
        panic!("two turns");
    };

    let forked = fork(&mut client, &thread, first).await;

    assert_eq!(forked.title, "Fork of First");
    assert_eq!(forked.state, ThreadState::Idle);
    let branch = format!("{}-2", thread.worktree.branch);
    assert_eq!(forked.worktree.branch, branch);
    assert_eq!(
        git(&forked.worktree.path, &["branch", "--show-current"]),
        branch
    );
    assert_eq!(
        (
            forked.worktree.base.as_str(),
            forked.worktree.target.as_str()
        ),
        (
            thread.worktree.base.as_str(),
            thread.worktree.target.as_str()
        )
    );
    let notes = |thread: &Thread| std::fs::read_to_string(thread.worktree.path.join("notes.txt"));
    assert_eq!(notes(&forked).expect("notes"), "note\n");
    assert_eq!(
        notes(&thread).expect("notes"),
        "note\nnote\n",
        "the original stays"
    );
    assert_eq!(turns(&mut client, &forked).await.len(), 1);
    assert_eq!(
        log(&mut client, &forked).await.last().map(String::as_str),
        Some("forked from First")
    );

    // The session holds the second turn too, so the fork's starts over and hears the first.
    say(&mut client, &forked, "Third").await;
    assert!(!last_line(&forked, "args").contains("--resume"));
    let heard = last_line(&forked, "heard");
    assert!(
        heard.contains("User: First") && heard.contains("Third"),
        "{heard}"
    );
    assert!(!heard.contains("Second"), "{heard}");

    // Its copied turn keeps what it changed, so it can be rewound.
    let copied = turns(&mut client, &forked).await[0];
    let _: Thread = client
        .result(
            "turn.rewind",
            json!({ "thread": forked.id, "turn": copied }),
        )
        .await;
    assert!(
        notes(&forked).is_err(),
        "before the first turn there were no notes"
    );
    assert_eq!(notes(&thread).expect("notes"), "note\nnote\n");
}

#[tokio::test]
async fn a_fork_of_the_latest_turn_copies_the_agents_session() {
    let running = daemon(Some(HEARS_ARGS), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let thread = create(&mut client, &project, "First").await;
    settled(&mut client, &thread, ThreadState::Idle).await;
    let [first] = turns(&mut client, &thread).await[..] else {
        panic!("one turn");
    };

    let forked = fork(&mut client, &thread, first).await;
    say(&mut client, &forked, "Again").await;

    let args = last_line(&forked, "args");
    assert!(
        args.contains("--resume s-1 --fork-session --session-id"),
        "{args}"
    );
    assert!(
        !last_line(&forked, "heard").contains("User: First"),
        "no recap"
    );
}

#[tokio::test]
async fn a_fork_not_yet_started_hears_a_recap_once_the_original_carries_on() {
    let running = daemon(Some(HEARS_ARGS), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let thread = create(&mut client, &project, "First").await;
    settled(&mut client, &thread, ThreadState::Idle).await;
    let [first] = turns(&mut client, &thread).await[..] else {
        panic!("one turn");
    };
    let forked = fork(&mut client, &thread, first).await;

    say(&mut client, &thread, "Second").await;
    say(&mut client, &forked, "Again").await;

    assert!(!last_line(&forked, "args").contains("--fork-session"));
    let heard = last_line(&forked, "heard");
    assert!(
        heard.contains("User: First") && !heard.contains("Second"),
        "{heard}"
    );
}

#[tokio::test]
async fn an_unfinished_turn_cant_be_forked() {
    let running = daemon(Some(WORKS), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let thread = create(&mut client, &project, "Work").await;
    let [turn] = turns(&mut client, &thread).await[..] else {
        panic!("one turn");
    };

    let message = refusal(
        client
            .call("turn.fork", json!({ "thread": thread.id, "turn": turn }))
            .await,
    );

    assert_eq!(
        message,
        "the thread can't be forked: that turn hasn't finished"
    );
}
