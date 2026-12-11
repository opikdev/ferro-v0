mod common;

use ferro_protocol::{
    Terminal, TerminalPurpose, TerminalScrollback, TerminalSize, TerminalState, ThreadState,
};
use serde_json::json;

use self::common::{Client, LONG_IDLE, add_project, create, daemon, settled, trust};

/// Ends each message's turn at once.
const QUIET: &str = r#"#!/bin/sh
while IFS= read -r line; do
  case "$line" in
    *'"type":"user"'*)
      echo '{"type":"system","subtype":"init","session_id":"s-1"}'
      echo '{"type":"result","subtype":"success","is_error":false,"result":"ok","session_id":"s-1"}'
      ;;
  esac
done
"#;

const SIZE: TerminalSize = TerminalSize { cols: 80, rows: 24 };

async fn ended(client: &mut Client, terminal: &Terminal) -> Terminal {
    client
        .notification("terminal.updated", |updated: &Terminal| {
            updated.id == terminal.id && updated.state.ended()
        })
        .await
}

#[tokio::test(flavor = "multi_thread")]
async fn a_shell_runs_in_the_worktree_keeps_its_output_and_spots_addresses() {
    let running = daemon(Some(QUIET), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let thread = create(&mut client, &project, "Hi").await;
    settled(&mut client, &thread, ThreadState::Idle).await;

    let shell: Terminal = client
        .result(
            "terminal.open",
            json!({ "thread": thread.id, "purpose": "shell", "size": SIZE }),
        )
        .await;
    assert_eq!(shell.purpose, TerminalPurpose::Shell);
    let again: Terminal = client
        .result(
            "terminal.open",
            json!({ "thread": thread.id, "purpose": "shell", "size": SIZE }),
        )
        .await;
    assert_eq!(again.id, shell.id);
    assert_eq!(shell.state, TerminalState::Running);

    client
        .result::<()>(
            "terminal.write",
            json!({ "terminal": shell.id, "data": "sleep 1\n" }),
        )
        .await;
    client
        .notification("terminal.updated", |updated: &Terminal| {
            updated.id == shell.id && updated.busy
        })
        .await;
    client
        .notification("terminal.updated", |updated: &Terminal| {
            updated.id == shell.id && !updated.busy
        })
        .await;

    // Typed out whole, a URL could be quoted by the user's shell setup before it runs.
    client
        .result::<()>(
            "terminal.write",
            json!({ "terminal": shell.id, "data": "echo ferro-$((40+2)) in $(pwd -P); printf 'Local: %s://0.0.0.0:%s/\\n' http 4002; exit 7\n" }),
        )
        .await;
    let ended = ended(&mut client, &shell).await;
    assert_eq!(ended.state, TerminalState::Crashed);
    assert_eq!(ended.exit_code, Some(7));
    assert_eq!(ended.urls, ["http://localhost:4002/"]);

    let scrollback: TerminalScrollback = client
        .result("terminal.scrollback", json!({ "terminal": shell.id }))
        .await;
    let worktree = thread.worktree.path.canonicalize().expect("the worktree");
    assert!(
        scrollback
            .data
            .contains(&format!("ferro-42 in {}", worktree.display())),
        "{}",
        scrollback.data
    );
    assert_eq!(scrollback.end, scrollback.data.len() as u64);

    let listed: Vec<Terminal> = client
        .result("terminal.list", json!({ "thread": thread.id }))
        .await;
    assert_eq!(listed, [ended]);
    client
        .result::<()>("terminal.close", json!({ "terminal": shell.id }))
        .await;
    let listed: Vec<Terminal> = client
        .result("terminal.list", json!({ "thread": thread.id }))
        .await;
    assert_eq!(listed, []);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_dev_server_needs_a_command_restarts_in_place_and_keeps_its_port() {
    let running = daemon(Some(QUIET), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let thread = create(&mut client, &project, "Hi").await;
    settled(&mut client, &thread, ThreadState::Idle).await;

    let setup = json!({ "thread": thread.id, "purpose": "setup", "size": SIZE });
    let refused = client.call("terminal.open", setup).await;
    assert!(format!("{refused:?}").contains("setup.run"), "{refused:?}");

    let open = json!({ "thread": thread.id, "purpose": "devServer", "size": SIZE });
    let refused = client.call("terminal.open", open.clone()).await;
    assert!(
        format!("{refused:?}").contains("no dev server command"),
        "{refused:?}"
    );

    let package = thread.worktree.path.join("package.json");
    std::fs::write(&package, r#"{ "scripts": { "dev": "sleep 30" } }"#)
        .expect("writes package.json");
    let server: Terminal = client.result("terminal.open", open.clone()).await;
    assert_eq!(server.command, "npm run dev");
    assert_eq!(server.state, TerminalState::Starting);
    let port = server.port.expect("a port of its own");
    let again: Terminal = client.result("terminal.open", open.clone()).await;
    assert_eq!(again.id, server.id);

    let restarted: Terminal = client
        .result("terminal.restart", json!({ "terminal": server.id }))
        .await;
    assert_eq!(restarted.id, server.id);
    assert_eq!(restarted.port, Some(port));
    assert!(restarted.started_at >= server.started_at);

    client
        .result::<()>("terminal.stop", json!({ "terminal": server.id }))
        .await;
    let stopped = ended(&mut client, &server).await;
    assert_eq!(stopped.state, TerminalState::Stopped);
    let listed: Vec<Terminal> = client
        .result("terminal.list", json!({ "thread": thread.id }))
        .await;
    assert_eq!(listed, [stopped], "a stopped server stays to be read");

    let project_file = project.path.join(".ferro/project.toml");
    std::fs::create_dir_all(project_file.parent().expect("a folder")).expect("makes .ferro");
    std::fs::write(&project_file, "dev = \"exit 3\"").expect("writes project.toml");
    trust(&mut client, &project).await;
    let failing: Terminal = client.result("terminal.open", open).await;
    assert_eq!(failing.command, "exit 3");
    assert_ne!(failing.id, server.id);
    assert_eq!(failing.port, Some(port), "the thread keeps its port");
    let crashed = ended(&mut client, &failing).await;
    assert_eq!(crashed.state, TerminalState::Crashed);
    assert_eq!(crashed.exit_code, Some(3));
    let listed: Vec<Terminal> = client
        .result("terminal.list", json!({ "thread": thread.id }))
        .await;
    assert_eq!(listed, [crashed], "the new server replaces the stopped one");
}
