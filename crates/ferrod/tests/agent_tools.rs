//! An agent reads its task and files follow-ups through `ferrod mcp`, as its provider would start
//! it from the MCP config Ferro passes.

mod common;

use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::time::Duration;

use common::{Client, LONG_IDLE, Running, WAIT, add_project, fake_claude, spawn, temp_home};
use ferro_protocol::{MadeBy, Outcome, Project, Provider, Response, Task, TaskStatus};
use ferrod::Options;
use serde_json::{Value, json};

const POLL: Duration = Duration::from_millis(20);

/// On its first turn, runs the tool server from its `--mcp-config` and makes the calls below,
/// saving the server's answers next to itself; then waits, and exits once interrupted.
const FILES_FOLLOW_UPS: &str = r#"#!/bin/sh
here=$(dirname "$0")
for arg in "$@"; do
  case "$arg" in
    --mcp-config=*) config=${arg#--mcp-config=} ;;
  esac
done
field() { printf '%s' "$config" | sed "s/.*\"$1\":\"\([^\"]*\)\".*/\1/"; }
call() { printf '{"jsonrpc":"2.0","id":%s,"method":"tools/call","params":{"name":"%s","arguments":%s}}\n' "$1" "$2" "$3"; }
while IFS= read -r line; do
  case "$line" in
    *'"type":"user"'*)
      if [ ! -e "$here/answers" ]; then
        printf '%s\n' "$config" > "$here/config"
        {
          echo '{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}'
          echo '{"jsonrpc":"2.0","method":"notifications/initialized"}'
          echo '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
          call 2 board_task '{}'
          call 3 board_file '{"title":"Return Retry-After on 429s","description":"The API drops the header.","criteria":["429s carry Retry-After"],"after_mine":true,"key":"retry"}'
          call 4 board_file '{"title":"Return Retry-After on 429s","description":"Again.","key":"retry"}'
          call 5 board_file '{"title":"return retry-after on 429s!","description":"Same work, new words."}'
          call 6 board_file '{"title":"Two","description":"d"}'
          call 7 board_file '{"title":"Three","description":"d"}'
          call 8 board_file '{"title":"Four","description":"d"}'
          call 9 board_file '{"title":"Five","description":"d"}'
          call 10 board_file '{"title":"Six","description":"d"}'
          call 11 board_search '{"query":"retry"}'
        } | FERRO_HOME=$(field FERRO_HOME) FERRO_TOOL_TOKEN=$(field FERRO_TOOL_TOKEN) "$(field command)" mcp > "$here/answers.part"
        mv "$here/answers.part" "$here/answers"
      fi
      echo '{"type":"system","subtype":"init","session_id":"s-1"}'
      ;;
    *'"subtype":"interrupt"'*)
      echo '{"type":"result","subtype":"error_during_execution","is_error":true,"session_id":"s-1"}'
      exit 0
      ;;
  esac
done
"#;

/// Each answer's text, and whether it is an error, by request id.
fn answers(raw: &str) -> HashMap<u64, (String, bool)> {
    raw.lines()
        .map(|line| serde_json::from_str::<Value>(line).expect("each answer is JSON"))
        .filter_map(|answer| {
            let id = answer["id"].as_u64()?;
            let text = answer["result"]["content"][0]["text"]
                .as_str()
                .unwrap_or_default()
                .to_string();
            let failed = answer["result"]["isError"].as_bool().unwrap_or(false);
            Some((id, (text, failed)))
        })
        .collect()
}

async fn with_tools() -> Running {
    let (dir, home) = temp_home();
    let claude = fake_claude(dir.path(), FILES_FOLLOW_UPS);
    spawn(
        dir,
        home,
        Options {
            idle_timeout: LONG_IDLE,
            providers: [(Provider::Claude, claude)].into_iter().collect(),
            tool_program: Some(env!("CARGO_BIN_EXE_ferrod").into()),
            ..Options::default()
        },
    )
    .await
}

/// A Todo task for an agent, which the scheduler starts at once.
async fn agent_task(client: &mut Client, project: &Project) -> Task {
    client
        .result(
            "task.create",
            json!({
                "project": project.id,
                "title": "Add rate limits",
                "description": "Limit each key to 100 requests a minute.",
                "criteria": ["Over the limit gets a 429"],
                "priority": "none",
                "parent": null,
                "blockedBy": [],
                "delegate": "agent",
                "workflow": "ship",
                "provider": "claude",
                "model": null,
                "effort": null,
                "status": "todo",
            }),
        )
        .await
}

async fn saved(path: &Path) -> String {
    tokio::time::timeout(WAIT, async {
        while !path.exists() {
            tokio::time::sleep(POLL).await;
        }
    })
    .await
    .expect("the agent makes its calls in time");
    fs::read_to_string(path).expect("saved")
}

#[tokio::test]
async fn an_agent_reads_its_task_and_files_follow_ups_into_triage() {
    let running = with_tools().await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let own = agent_task(&mut client, &project).await;

    let answers = answers(&saved(&running.dir.path().join("answers")).await);
    let text = |id: u64| match answers.get(&id) {
        Some((text, failed)) => (text.as_str(), *failed),
        None => panic!("no answer {id} in {answers:?}"),
    };
    let (task, _) = text(2);
    assert!(task.contains("Add rate limits"), "{task}");
    assert!(task.contains("Over the limit gets a 429"), "{task}");
    assert!(task.contains("<task-text>"), "{task}");
    assert_eq!(
        text(3),
        (
            "Filed REP-2 in Triage, where the user accepts or deletes it.",
            false
        )
    );
    assert_eq!(text(4), ("Already filed as REP-2.", false));
    let (alike, _) = text(5);
    assert!(alike.starts_with("Nothing filed"), "{alike}");
    assert!(alike.contains("REP-2"), "{alike}");
    for id in 6..=9 {
        assert!(!text(id).1, "call {id} files: {}", text(id).0);
    }
    let (sixth, refused) = text(10);
    assert!(refused, "the sixth follow-up is refused: {sixth}");
    assert!(sixth.contains("filed enough"), "{sixth}");
    let (found, _) = text(11);
    assert_eq!(found.trim(), "REP-2 · triage · Return Retry-After on 429s");

    let tasks: Vec<Task> = client.result("task.list", json!(null)).await;
    let by_agent: Vec<&Task> = tasks
        .iter()
        .filter(|task| task.made_by == MadeBy::Agent)
        .collect();
    assert_eq!(by_agent.len(), 5);
    let retry = by_agent
        .iter()
        .find(|task| task.number == 2)
        .expect("the first follow-up");
    assert_eq!(retry.status, TaskStatus::Triage);
    assert_eq!(retry.source, Some(own.id));
    assert_eq!(retry.blocked_by, vec![own.id]);
    assert_eq!(retry.criteria, vec!["429s carry Retry-After".to_string()]);
}

#[tokio::test]
async fn a_token_works_only_while_its_agents_session_lasts() {
    let running = with_tools().await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let own = agent_task(&mut client, &project).await;
    let config: Value = serde_json::from_str(&saved(&running.dir.path().join("config")).await)
        .expect("the config is JSON");
    let token = &config["mcpServers"]["ferro"]["env"]["FERRO_TOOL_TOKEN"];
    let _: String = client.result("board.task", json!({ "token": token })).await;

    // Closing the task stops the agent, and its session ends with it.
    let _: Task = client
        .result(
            "task.setStatus",
            json!({ "task": own.id, "status": "canceled" }),
        )
        .await;
    tokio::time::timeout(WAIT, async {
        loop {
            let response: Response = client.call("board.task", json!({ "token": token })).await;
            if let Outcome::Error(error) = response.outcome {
                assert!(error.message.starts_with("only an agent"), "{error:?}");
                return;
            }
            tokio::time::sleep(POLL).await;
        }
    })
    .await
    .expect("the token stops working once the session ends");
}
