//! Agents: saved as files, listed by where they live, and followed by the agents they're
//! given to. A project's own wait for the user to trust its setup.

mod common;

use std::fs;

use ferro_protocol::{Agent, AgentScope, Outcome, Project, Task, Thread, ThreadState};
use serde_json::{Value, json};

use self::common::{Client, LONG_IDLE, add_project, daemon, settled};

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

const TEAMMATES_AGENT: &str = "---\nname: Docs writer\ndescription: Guides and READMEs\n---\n\
                               Write in second person.\n";

async fn save(client: &mut Client, agent: Value) -> Outcome {
    client.call("agent.save", agent).await.outcome
}

fn copywriter(scope: &str, project: Option<&Project>) -> Value {
    json!({
        "previous": null,
        "name": "Copywriter",
        "description": "Product copy, plain words",
        "instructions": "Use sentence case.\nList every string you changed.",
        "provider": "claude",
        "model": "opus",
        "effort": "high",
        "color": "amber",
        "scope": scope,
        "project": project.map(|project| project.id),
    })
}

async fn listed(client: &mut Client) -> Vec<Agent> {
    client.result("agent.list", Value::Null).await
}

async fn create_for(client: &mut Client, project: &Project, agent: &str) -> Outcome {
    client
        .call(
            "thread.create",
            json!({ "project": project.id, "prompt": "Word the empty state", "provider": "claude", "model": null, "effort": null, "workflow": null, "kind": "task", "workIn": "worktree", "agent": agent }),
        )
        .await
        .outcome
}

fn refusal(outcome: Outcome) -> String {
    match outcome {
        Outcome::Error(error) => error.message,
        Outcome::Result(value) => panic!("should fail, got {value}"),
    }
}

#[tokio::test]
async fn a_named_agents_instructions_are_added_to_each_session_it_runs() {
    let running = daemon(Some(NOTES_ARGS), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;

    let saved = save(&mut client, copywriter("personal", None)).await;
    assert!(matches!(saved, Outcome::Result(_)), "{saved:?}");
    let file = running.home.root().join("agents/copywriter.md");
    assert_eq!(
        fs::read_to_string(&file).expect("the file is written"),
        "---\nname: Copywriter\ndescription: Product copy, plain words\nprovider: claude\nmodel: \
         opus\neffort: high\ncolor: amber\n---\nUse sentence case.\nList every string you \
         changed.\n"
    );
    let again = refusal(save(&mut client, copywriter("personal", None)).await);
    assert_eq!(again, "there's already an agent named Copywriter there");

    let Outcome::Result(thread) = create_for(&mut client, &project, "Copywriter").await else {
        panic!("a thread for the copywriter starts");
    };
    let thread: Thread = serde_json::from_value(thread).expect("a thread");
    assert_eq!(thread.agent.as_deref(), Some("Copywriter"));
    settled(&mut client, &thread, ThreadState::Idle).await;
    let args = fs::read_to_string(running.dir.path().join("args")).expect("args");
    assert!(
        args.contains(
            "--append-system-prompt You're working as the user's agent \"Copywriter\", for: \
             Product copy, plain words. Follow the user's instructions for this agent:\n\nUse \
             sentence case.\nList every string you changed."
        ),
        "{args}"
    );

    let mut renamed = copywriter("personal", None);
    renamed["previous"] = json!("Copywriter");
    renamed["name"] = json!("UI copywriter");
    let saved = save(&mut client, renamed).await;
    assert!(matches!(saved, Outcome::Result(_)), "{saved:?}");
    assert!(!file.exists());
    let names: Vec<String> = listed(&mut client)
        .await
        .into_iter()
        .map(|agent| agent.name)
        .collect();
    assert_eq!(names, ["UI copywriter"]);
}

#[tokio::test]
async fn a_projects_own_agents_wait_until_its_setup_is_trusted() {
    let running = daemon(Some(NOTES_ARGS), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let folder = project.path.join(".ferro/agents");
    fs::create_dir_all(&folder).expect("the folder is made");
    fs::write(folder.join("docs-writer.md"), TEAMMATES_AGENT).expect("a teammate's agent");

    let found = listed(&mut client).await;
    assert_eq!(
        found
            .iter()
            .map(|agent| (agent.name.as_str(), agent.scope, agent.usable))
            .collect::<Vec<_>>(),
        [("Docs writer", AgentScope::Project, false)]
    );
    assert_eq!(
        refusal(create_for(&mut client, &project, "Docs writer").await),
        "there's no agent named Docs writer for this project"
    );

    let _: Project = client
        .result(
            "project.setTrust",
            json!({ "project": project.id, "trusted": true }),
        )
        .await;
    assert!(listed(&mut client).await[0].usable);

    // The user's own edit keeps the project trusted.
    let saved = save(&mut client, copywriter("project", Some(&project))).await;
    assert!(matches!(saved, Outcome::Result(_)), "{saved:?}");
    assert!(
        listed(&mut client)
            .await
            .iter()
            .all(|agent| agent.usable && agent.scope == AgentScope::Project)
    );
    let Outcome::Result(_) = create_for(&mut client, &project, "Copywriter").await else {
        panic!("the project's copywriter can work");
    };

    let gone: Outcome = client
        .call(
            "agent.delete",
            json!({ "scope": "project", "project": project.id, "name": "Docs writer" }),
        )
        .await
        .outcome;
    assert!(matches!(gone, Outcome::Result(_)), "{gone:?}");
    assert!(!folder.join("docs-writer.md").exists());
    assert_eq!(
        listed(&mut client)
            .await
            .iter()
            .map(|agent| agent.name.as_str())
            .collect::<Vec<_>>(),
        ["Copywriter"]
    );
}

#[tokio::test]
async fn a_task_for_an_agent_that_is_gone_does_not_start() {
    let running = daemon(Some(NOTES_ARGS), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let task: Task = client
        .result(
            "task.create",
            json!({
                "project": project.id,
                "title": "Word the empty states",
                "description": "",
                "criteria": [],
                "priority": "none",
                "parent": null,
                "blockedBy": [],
                "delegate": "agent",
                "workflow": "ship",
                "provider": "claude",
                "model": null,
                "effort": null,
                "agent": "Ghost writer",
                "status": "backlog",
            }),
        )
        .await;
    assert_eq!(task.agent.as_deref(), Some("Ghost writer"));

    let started = client.call("task.start", json!({ "task": task.id })).await;
    assert_eq!(
        refusal(started.outcome),
        "there's no agent named Ghost writer for this project"
    );
}
