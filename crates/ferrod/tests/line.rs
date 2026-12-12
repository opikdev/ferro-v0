mod common;

use std::fs;
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};
use std::time::Duration;

use ferro_protocol::{CiState, Gate, Project, Provider, SetupOutput, Stage, Thread, ThreadState};
use ferrod::Options;
use serde_json::{Value, json};

use self::common::{
    Client, LONG_IDLE, Running, add_project, create_from, create_on, fake_claude, git, log, spawn,
    temp_home, trust,
};

/// Builds on each message, fixes what each kind of fix prompt asks, reviews when run read-only,
/// and writes commit messages. It approves a change only while an `approve` file sits beside it.
const AGENT: &str = r#"#!/bin/sh
here=$(dirname "$0")
case "$*" in
  *"--output-format text"*) echo 'feat(calc): add the calculator'; exit 0 ;;
  *"--permission-mode plan"*) role=reviewer ;;
  *) role=builder ;;
esac
while IFS= read -r line; do
  case "$line" in
    *'"type":"user"'*) ;;
    *) continue ;;
  esac
  echo '{"type":"system","subtype":"init","session_id":"s-1"}'
  if [ "$role" = reviewer ]; then
    if [ -f "$here/approve" ]; then
      echo '{"type":"assistant","message":{"id":"r1","model":"m","content":[{"type":"text","text":"{\"approved\": true, \"summary\": \"Does what was asked.\", \"notes\": []}"}]}}'
    else
      echo '{"type":"assistant","message":{"id":"r1","model":"m","content":[{"type":"text","text":"{\"approved\": false, \"summary\": \"Not yet.\", \"notes\": [\"calc.txt:1: handle zero\"]}"}]}}'
    fi
  else
    case "$line" in
      *"Don't commit, push"*) echo told >> "$here/told" ;;
    esac
    case "$line" in
      *"Ferro ran the project"*) touch fixed ;;
      *"The Reviewer asked"*) echo reviewed >> calc.txt ;;
      *"CI failed"*) echo ci >> calc.txt ;;
      *) echo calc > calc.txt ;;
    esac
    echo '{"type":"assistant","message":{"id":"b1","model":"m","content":[{"type":"text","text":"Done."}]}}'
  fi
  echo '{"type":"result","subtype":"success","is_error":false,"result":"ok","session_id":"s-1"}'
done
"#;

/// Stands in for GitHub's CLI: opens pull request 7, shows `pr.json` beside it, and notes calls.
const GH: &str = r#"#!/bin/sh
here=$(dirname "$0")
echo "$*" >> "$here/gh-calls"
case "$1 $2" in
  "auth status") ;;
  "pr create") echo "https://github.com/o/r/pull/7" ;;
  "pr view") cat "$here/pr.json" ;;
  "pr merge") ;;
  "run view") echo "e2e: expected 4, got 5" ;;
  *) exit 1 ;;
esac
"#;

const POLL: Duration = Duration::from_millis(100);

async fn factory(gh: bool) -> Running {
    let (dir, home) = temp_home();
    let claude = fake_claude(dir.path(), AGENT);
    let gh = gh.then(|| {
        let program = dir.path().join("gh");
        fs::write(&program, GH).expect("writes gh");
        fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).expect("runnable");
        program
    });
    spawn(
        dir,
        home,
        Options {
            idle_timeout: LONG_IDLE,
            providers: [(Provider::Claude, claude)].into(),
            gh,
            pr_poll: POLL,
            tool_program: None,
            user_home: None,
            compat_url: None,
        },
    )
    .await
}

/// Waits for the thread to reach a point on its line.
async fn reaches(
    client: &mut Client,
    thread: &Thread,
    at: impl Fn(&ferro_protocol::Line) -> bool,
) -> Thread {
    client
        .notification("thread.updated", |updated: &Thread| {
            updated.id == thread.id && updated.line.as_ref().is_some_and(&at)
        })
        .await
}

fn commit_all(repo: &Path, message: &str) {
    git(repo, &["add", "--all"]);
    git(repo, &["commit", "--quiet", "-m", message]);
}

fn add_check(project: &Project, name: &str, run: &str) {
    let folder = project.path.join(".ferro");
    fs::create_dir_all(&folder).expect("a .ferro folder");
    fs::write(
        folder.join("project.toml"),
        format!("[[checks]]\nname = \"{name}\"\nrun = \"{run}\"\n"),
    )
    .expect("writes the project file");
    commit_all(&project.path, "add checks");
}

fn write_config(project: &Project, text: &str) {
    let folder = project.path.join(".ferro");
    fs::create_dir_all(&folder).expect("a .ferro folder");
    fs::write(folder.join("project.toml"), text).expect("writes the project file");
}

fn approve(running: &Running) -> PathBuf {
    let file = running.dir.path().join("approve");
    fs::write(&file, "").expect("approves");
    file
}

#[tokio::test]
async fn a_change_is_fixed_until_checks_pass_then_reviewed_shipped_and_merged() {
    let running = factory(false).await;
    approve(&running);
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    add_check(&project, "fixed", "test -f fixed");
    trust(&mut client, &project).await;

    let thread = create_on(&mut client, &project, "Add the calculator", Some("ship")).await;
    let waiting = reaches(&mut client, &thread, |line| line.gate == Some(Gate::Ship)).await;

    assert_eq!(waiting.state, ThreadState::NeedsYou);
    assert_eq!(
        log(&mut client, &thread).await,
        [
            "started: Add the calculator",
            "reply: Done.",
            "ended completed",
            "checks: fixed failed",
            "Checks fix: Ferro ran the project's checks and some failed. Fix what they found, \
             then stop: Ferro runs them again.",
            "reply: Done.",
            "ended completed",
            "checks: fixed passed",
            "review approved: Does what was asked.",
        ]
    );

    client
        .result::<()>("line.ship", json!({ "thread": thread.id }))
        .await;
    reaches(&mut client, &thread, |line| line.gate == Some(Gate::Merge)).await;
    client
        .result::<()>("line.merge", json!({ "thread": thread.id }))
        .await;
    let merged = reaches(&mut client, &thread, |line| line.stage == Stage::Done).await;

    assert_eq!(merged.state, ThreadState::Idle);
    assert_eq!(
        log(&mut client, &thread).await[9..],
        ["shipped", "merged into main"]
    );
    assert_eq!(
        git(&project.path, &["log", "--format=%s", "-3"]),
        "feat(calc): add the calculator\nadd checks\nfirst"
    );
    assert_eq!(
        fs::read_to_string(project.path.join("calc.txt")).expect("merged into the checkout"),
        "calc\n"
    );
    assert!(!thread.worktree.path.exists(), "the worktree is removed");
    assert_eq!(
        git(
            &project.path,
            &["branch", "--list", &thread.worktree.branch]
        ),
        ""
    );
}

#[tokio::test]
async fn the_line_stops_when_the_reviewer_still_wants_changes_after_its_rounds() {
    let running = factory(false).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;

    let thread = create_on(&mut client, &project, "Add the calculator", Some("ship")).await;
    let stopped = reaches(&mut client, &thread, |line| {
        matches!(line.gate, Some(Gate::Stuck { .. }))
    })
    .await;

    assert_eq!(stopped.state, ThreadState::NeedsYou);
    let line = stopped.line.expect("a line");
    assert_eq!((line.stage, line.rounds), (Stage::Review, 2));
    let reviews: Vec<String> = log(&mut client, &thread)
        .await
        .into_iter()
        .filter(|entry| entry.starts_with("review") || entry.starts_with("stopped"))
        .collect();
    assert_eq!(
        reviews,
        [
            "review wants changes: Not yet.",
            "review wants changes: Not yet.",
            "review wants changes: Not yet.",
            "stopped: The Reviewer still wants changes after 2 fix rounds.",
        ]
    );
    assert_eq!(
        fs::read_to_string(thread.worktree.path.join("calc.txt")).expect("built"),
        "calc\nreviewed\nreviewed\n"
    );
    assert_eq!(
        fs::read_to_string(running.dir.path().join("told")).expect("the agent was told"),
        "told\n",
        "the agent hears how the line works once, when its session starts"
    );
}

#[tokio::test]
async fn a_quick_fix_skips_review_and_lands_when_shipped() {
    let running = factory(false).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;

    let thread = create_on(&mut client, &project, "Fix the typo", Some("quickFix")).await;
    reaches(&mut client, &thread, |line| line.gate == Some(Gate::Ship)).await;
    client
        .result::<()>("line.ship", json!({ "thread": thread.id }))
        .await;
    reaches(&mut client, &thread, |line| line.stage == Stage::Done).await;

    assert_eq!(
        log(&mut client, &thread).await,
        [
            "started: Fix the typo",
            "reply: Done.",
            "ended completed",
            "checks: ",
            "shipped",
            "merged into main",
        ]
    );
    assert_eq!(
        git(&project.path, &["log", "--format=%s", "-1"]),
        "feat(calc): add the calculator"
    );
}

#[tokio::test]
async fn a_change_lands_on_the_branch_it_started_from() {
    let running = factory(false).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    git(&project.path, &["branch", "release"]);
    let main = git(&project.path, &["rev-parse", "main"]);

    let thread = create_from(
        &mut client,
        &project,
        "Fix the typo",
        Some("quickFix"),
        Some("release"),
    )
    .await;
    reaches(&mut client, &thread, |line| line.gate == Some(Gate::Ship)).await;
    client
        .result::<()>("line.ship", json!({ "thread": thread.id }))
        .await;
    reaches(&mut client, &thread, |line| line.stage == Stage::Done).await;

    assert_eq!(
        log(&mut client, &thread).await.last().map(String::as_str),
        Some("merged into release")
    );
    assert_eq!(
        git(&project.path, &["log", "--format=%s", "-1", "release"]),
        "feat(calc): add the calculator"
    );
    assert_eq!(
        git(&project.path, &["rev-parse", "main"]),
        main,
        "main stays put"
    );
}

#[tokio::test]
async fn a_pull_request_gets_ci_fixes_and_merges_once_green() {
    let running = factory(true).await;
    approve(&running);
    let dir = running.dir.path().to_owned();
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, &dir).await;
    // A remote whose address names GitHub, so Ferro takes it for a GitHub repository.
    let remote = dir.join("github.com/o/r.git");
    fs::create_dir_all(&remote).expect("remote folder");
    git(&remote, &["init", "--quiet", "--bare"]);
    git(
        &project.path,
        &["remote", "add", "origin", &remote.to_string_lossy()],
    );
    git(&project.path, &["push", "--quiet", "origin", "main"]);
    let pr_json = |head: &str, conclusion: &str| {
        let check = json!({"name": "e2e", "status": "COMPLETED", "conclusion": conclusion,
            "detailsUrl": "https://github.com/o/r/actions/runs/9/job/1"});
        let view = json!({"state": "OPEN", "headRefOid": head, "mergeable": "MERGEABLE",
            "statusCheckRollup": [check]});
        fs::write(dir.join("pr.json"), view.to_string()).expect("writes pr.json");
    };
    pr_json("none yet", "");

    let thread = create_on(&mut client, &project, "Add the calculator", Some("ship")).await;
    reaches(&mut client, &thread, |line| line.gate == Some(Gate::Ship)).await;
    client
        .result::<()>("line.ship", json!({ "thread": thread.id }))
        .await;
    let opened = reaches(&mut client, &thread, |line| line.pr.is_some()).await;
    let pr = opened
        .line
        .and_then(|line| line.pr)
        .expect("a pull request");
    assert_eq!((pr.number, pr.ci), (7, CiState::Pending));
    let branch = &thread.worktree.branch;
    assert_eq!(git(&remote, &["rev-parse", branch]), pr.head);

    pr_json(&pr.head, "FAILURE");
    let fixed = reaches(&mut client, &thread, |line| {
        line.pr.as_ref().is_some_and(|fixed| fixed.head != pr.head)
    })
    .await;
    let fixed_head = fixed
        .line
        .and_then(|line| line.pr)
        .expect("still a pull request")
        .head;
    assert_eq!(git(&remote, &["rev-parse", branch]), fixed_head);
    // GitHub still reports the old head for a while; Ferro waits rather than going back to it.
    tokio::time::sleep(POLL * 5).await;
    let still: Vec<Thread> = client.result("thread.list", Value::Null).await;
    let still = still
        .into_iter()
        .find(|listed| listed.id == thread.id)
        .expect("listed");
    assert_eq!(
        still.line.and_then(|line| line.pr).map(|pr| pr.head),
        Some(fixed_head.clone())
    );

    pr_json(&fixed_head, "SUCCESS");
    let green = reaches(&mut client, &thread, |line| line.gate == Some(Gate::Merge)).await;
    assert_eq!(green.state, ThreadState::NeedsYou);
    client
        .result::<()>("line.merge", json!({ "thread": thread.id }))
        .await;
    reaches(&mut client, &thread, |line| line.stage == Stage::Done).await;

    let entries = log(&mut client, &thread).await;
    let from_ship = entries
        .iter()
        .position(|entry| entry == "shipped as #7")
        .expect("shipped");
    assert_eq!(
        entries[from_ship..],
        [
            "shipped as #7",
            "ci: 1 failed",
            "Ci fix: CI failed on the pull request. Fix it, then stop: Ferro commits and pushes \
             your fix.",
            "reply: Done.",
            "ended completed",
            "checks: ",
            "ci: 0 failed",
            "merged into main",
        ]
    );
    let calls = fs::read_to_string(dir.join("gh-calls")).expect("gh ran");
    assert!(calls.contains("run view 9 --log-failed"), "{calls}");
    assert!(
        calls.contains(&format!(
            "pr merge 7 --squash --match-head-commit {fixed_head}"
        )),
        "{calls}"
    );
    assert_eq!(git(&remote, &["branch", "--list", branch]), "");
    assert!(!thread.worktree.path.exists(), "the worktree is removed");
}

#[tokio::test]
async fn a_change_waiting_to_ship_still_waits_after_a_restart() {
    let running = factory(false).await;
    approve(&running);
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let thread = create_on(&mut client, &project, "Add the calculator", Some("ship")).await;
    reaches(&mut client, &thread, |line| line.gate == Some(Gate::Ship)).await;

    let Running { dir, home, task } = running;
    task.crash().await;
    let claude = dir.path().join("claude");
    let options = Options {
        idle_timeout: LONG_IDLE,
        providers: [(Provider::Claude, claude)].into(),
        gh: None,
        pr_poll: POLL,
        tool_program: None,
        user_home: None,
        compat_url: None,
    };
    let running = spawn(dir, home, options).await;
    let mut client = Client::connect(&running.home).await;

    let threads: Vec<Thread> = client.result("thread.list", Value::Null).await;
    assert_eq!(threads[0].state, ThreadState::NeedsYou);
    assert_eq!(
        threads[0].line.as_ref().and_then(|line| line.gate.clone()),
        Some(Gate::Ship)
    );
    assert_eq!(
        log(&mut client, &thread).await.last().map(String::as_str),
        Some("review approved: Does what was asked.")
    );
}

#[tokio::test]
async fn a_new_worktree_gets_its_files_and_setup_before_the_agent_starts() {
    let running = factory(false).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    fs::write(project.path.join(".env"), "KEY=1").expect("writes .env");
    write_config(
        &project,
        "setup = \"cat .env > set-up\"\ncopy = [\".env\", \"missing\"]\n",
    );
    trust(&mut client, &project).await;

    let thread = create_on(&mut client, &project, "Fix the typo", Some("quickFix")).await;
    reaches(&mut client, &thread, |line| line.gate == Some(Gate::Ship)).await;

    assert_eq!(
        log(&mut client, &thread).await[..3],
        ["setup started", "setup passed", "started: Fix the typo"]
    );
    assert_eq!(
        fs::read_to_string(thread.worktree.path.join("set-up")).expect("set up"),
        "KEY=1",
        "setup ran after the listed files were copied in"
    );
}

#[tokio::test]
async fn a_failed_setup_is_shown_and_handed_to_the_agent() {
    let running = factory(false).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    write_config(&project, "setup = \"echo no network; exit 4\"\n");
    trust(&mut client, &project).await;

    let thread = create_on(&mut client, &project, "Fix the typo", Some("quickFix")).await;
    reaches(&mut client, &thread, |line| line.gate == Some(Gate::Ship)).await;

    let entries = log(&mut client, &thread).await;
    assert_eq!(entries[..2], ["setup started", "setup failed"]);
    assert!(
        entries[2].starts_with("started: Fix the typo\n\nThe project's setup command"),
        "{}",
        entries[2]
    );
    assert!(entries[2].contains("no network"), "{}", entries[2]);
}

#[tokio::test]
async fn a_running_setup_shows_its_output_and_can_be_skipped() {
    let running = factory(false).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    write_config(&project, "setup = \"echo installing; sleep 60\"\n");
    trust(&mut client, &project).await;

    let thread = create_on(&mut client, &project, "Fix the typo", Some("quickFix")).await;
    let output: SetupOutput = client
        .notification("setup.output", |output: &SetupOutput| {
            output.thread == thread.id
        })
        .await;
    assert_eq!(output.line, "installing");
    client
        .result::<Value>("thread.skipSetup", json!({ "thread": thread.id }))
        .await;
    reaches(&mut client, &thread, |line| line.gate == Some(Gate::Ship)).await;

    let entries = log(&mut client, &thread).await;
    assert_eq!(entries[..2], ["setup started", "setup skipped"]);
    assert!(
        entries[2].starts_with("started: Fix the typo\n\nThe project's setup command didn't run"),
        "{}",
        entries[2]
    );
}

#[tokio::test]
async fn an_untrusted_setup_waits_and_the_agent_starts_anyway() {
    let running = factory(false).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    write_config(&project, "setup = \"touch set-up\"\n");

    let thread = create_on(&mut client, &project, "Fix the typo", Some("quickFix")).await;
    reaches(&mut client, &thread, |line| line.gate == Some(Gate::Ship)).await;

    assert_eq!(
        log(&mut client, &thread).await[..2],
        ["setup waits for trust", "started: Fix the typo"]
    );
    assert!(!thread.worktree.path.join("set-up").exists());
}

#[tokio::test]
async fn the_project_sets_how_many_fix_rounds_a_change_gets() {
    let running = factory(false).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    write_config(&project, "fix_rounds = 1\n");

    let thread = create_on(&mut client, &project, "Add the calculator", Some("ship")).await;
    let stopped = reaches(&mut client, &thread, |line| {
        matches!(line.gate, Some(Gate::Stuck { .. }))
    })
    .await;

    assert_eq!(stopped.line.expect("a line").rounds, 1);
    assert_eq!(
        log(&mut client, &thread).await.last().map(String::as_str),
        Some("stopped: The Reviewer still wants changes after 1 fix round.")
    );
}
