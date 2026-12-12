//! Projects: tiles that never clash, renaming, removing and bringing back, finding a moved
//! folder, starting git, cloning, and what the first run checks and suggests.

mod common;

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use ferro_protocol::{
    Fit, GitIdentity, Outcome, Project, ProjectColor, ProjectSuggestion, Provider, Readiness,
    SignIn, Terminal, Thread, ThreadState,
};
use ferrod::Options;
use serde_json::{Value, json};
use tempfile::TempDir;

use self::common::{
    Client, LONG_IDLE, Running, add_project, create, daemon, fake_claude, git, git_repo, settled,
    start,
};

/// Answers each message at once, and says it's signed out when asked.
const SIGNED_OUT_CLAUDE: &str = r#"#!/bin/sh
case "$1 $2" in
  "--version ") echo "2.1.0 (Claude Code)"; exit 0 ;;
  "auth status") echo '{"loggedIn":false}'; exit 1 ;;
esac
while IFS= read -r line; do
  case "$line" in
    *'"type":"user"'*)
      echo '{"type":"system","subtype":"init","session_id":"s-1"}'
      echo '{"type":"result","subtype":"success","is_error":false,"result":"ok","session_id":"s-1"}'
      ;;
  esac
done
"#;

fn refusal(outcome: Outcome) -> String {
    match outcome {
        Outcome::Error(error) => error.message,
        Outcome::Result(value) => panic!("should fail, got {value}"),
    }
}

/// A repository in its own folder named `name`.
fn repo_named(dir: &Path, name: &str) -> PathBuf {
    let parent = dir.join(format!("{name}-parent"));
    let repo = git_repo(&parent);
    let named = dir.join(name);
    fs::rename(&repo, &named).expect("names the repository");
    named
}

async fn projects(client: &mut Client) -> Vec<Project> {
    client.result("project.list", Value::Null).await
}

/// A daemon whose idea of the user's home is a folder of its own, so git's identity and agent
/// sessions are the test's, not the machine's.
async fn with_home(claude: Option<&str>) -> (Running, TempDir) {
    let user = tempfile::tempdir().expect("a home for the user");
    let providers: HashMap<Provider, PathBuf> = claude
        .map(|script| (Provider::Claude, fake_claude(user.path(), script)))
        .into_iter()
        .collect();
    let running = start(Options {
        idle_timeout: LONG_IDLE,
        providers,
        user_home: Some(user.path().to_path_buf()),
        ..Options::default()
    })
    .await;
    (running, user)
}

#[tokio::test]
async fn projects_get_tiles_that_never_clash_and_can_be_renamed_and_recoloured() {
    let running = daemon(None, LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let api = repo_named(running.dir.path(), "api");
    let app = repo_named(running.dir.path(), "app");

    let first: Project = client.result("project.add", json!({ "path": api })).await;
    let second: Project = client.result("project.add", json!({ "path": app })).await;

    assert_eq!(
        (first.color, first.letters.as_str()),
        (ProjectColor::Sky, "A")
    );
    assert_eq!(
        (second.color, second.letters.as_str()),
        (ProjectColor::Amber, "Ap")
    );

    let renamed: Project = client
        .result(
            "project.update",
            json!({ "project": second.id, "name": " Website ", "color": "pink", "letters": " web " }),
        )
        .await;
    assert_eq!(
        (
            renamed.name.as_str(),
            renamed.color,
            renamed.letters.as_str()
        ),
        ("Website", ProjectColor::Pink, "We")
    );
    assert_eq!(renamed.path, second.path, "the folder isn't touched");
    let empty = client
        .call(
            "project.update",
            json!({ "project": second.id, "name": "  " }),
        )
        .await
        .outcome;
    assert_eq!(refusal(empty), "a name needs 1 to 60 characters");
}

#[tokio::test]
async fn a_removed_project_archives_its_threads_and_comes_back_with_them() {
    let running = daemon(Some(SIGNED_OUT_CLAUDE), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let thread = create(&mut client, &project, "Tidy the README").await;
    settled(&mut client, &thread, ThreadState::Idle).await;

    let _: () = client
        .result("project.remove", json!({ "project": project.id }))
        .await;

    assert_eq!(projects(&mut client).await, Vec::new());
    let live: Vec<Thread> = client.result("thread.list", Value::Null).await;
    let archived: Vec<Thread> = client.result("thread.archived", Value::Null).await;
    assert!(
        live.is_empty() && archived.is_empty(),
        "its threads go with it"
    );
    assert!(project.path.join("README.md").exists(), "the folder stays");

    let back: Project = client
        .result("project.add", json!({ "path": project.path }))
        .await;
    assert_eq!(back.id, project.id);
    let archived: Vec<Thread> = client.result("thread.archived", Value::Null).await;
    assert_eq!(
        archived.iter().map(|each| each.id).collect::<Vec<_>>(),
        vec![thread.id]
    );
}

#[tokio::test]
async fn a_moved_project_is_found_again_only_at_the_same_repository() {
    let running = daemon(Some(SIGNED_OUT_CLAUDE), LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let project = add_project(&mut client, running.dir.path()).await;
    let moved = running.dir.path().join("moved");
    fs::rename(&project.path, &moved).expect("moves the folder");

    let listed = projects(&mut client).await;
    assert!(listed[0].missing, "the project says its folder is gone");
    let started = client
        .call(
            "thread.create",
            json!({ "project": project.id, "prompt": "Hi", "provider": "claude", "model": null, "effort": null, "workflow": null, "kind": "task", "workIn": "worktree" }),
        )
        .await
        .outcome;
    assert_eq!(
        refusal(started),
        "the project's folder isn't there; locate it or remove the project"
    );

    // Made the same way in the same second, a second repository would share the first commit.
    let other = repo_named(running.dir.path(), "other");
    fs::write(other.join("README.md"), "another\n").expect("other words");
    git(&other, &["checkout", "--quiet", "--orphan", "fresh"]);
    git(&other, &["commit", "--quiet", "-am", "unrelated"]);
    git(&other, &["branch", "--quiet", "-D", "main"]);
    let wrong = client
        .call(
            "project.locate",
            json!({ "project": project.id, "path": other }),
        )
        .await
        .outcome;
    assert_eq!(refusal(wrong), "that folder holds a different repository");

    let found: Project = client
        .result(
            "project.locate",
            json!({ "project": project.id, "path": moved }),
        )
        .await;
    assert!(!found.missing);
    assert_eq!(found.path, moved.canonicalize().expect("the moved folder"));
}

#[tokio::test]
async fn new_projects_and_plain_folders_get_git_with_a_first_commit_nobody_had_to_sign() {
    let (running, user) = with_home(None).await;
    let mut client = Client::connect(&running.home).await;
    let parent = running.dir.path().join("work");
    fs::create_dir_all(&parent).expect("a folder for projects");

    let fresh: Project = client
        .result(
            "project.create",
            json!({ "name": "fresh", "parent": parent }),
        )
        .await;
    assert_eq!(fresh.default_branch.as_deref(), Some("main"));
    let email = git(&fresh.path, &["log", "--format=%ae"]);
    assert!(email.ends_with("@localhost"), "{email}");
    assert!(
        !user.path().join(".gitconfig").exists(),
        "the user's own git settings are left alone"
    );
    let committer: Option<GitIdentity> = client
        .result("project.committer", json!({ "project": fresh.id }))
        .await;
    assert_eq!(committer.map(|each| each.email), Some(email));

    let sam = json!({ "project": fresh.id, "name": " Sam Doe ", "email": "sam@example.com" });
    let changed: GitIdentity = client.result("project.setCommitter", sam).await;
    assert_eq!(changed.name, "Sam Doe");
    assert_eq!(
        git(&fresh.path, &["config", "--local", "user.name"]),
        "Sam Doe"
    );
    let nameless = json!({ "project": fresh.id, "name": "", "email": "sam" });
    let refused = client.call("project.setCommitter", nameless).await.outcome;
    assert_eq!(refusal(refused), "git needs a name and an email address");
    let again = client
        .call(
            "project.create",
            json!({ "name": "fresh", "parent": parent }),
        )
        .await
        .outcome;
    assert_eq!(refusal(again), "there's already a folder named fresh there");

    let notes = parent.join("notes");
    fs::create_dir_all(&notes).expect("a plain folder");
    fs::write(notes.join("todo.md"), "- ship\n").expect("a file in it");
    let plain: Project = client.result("project.add", json!({ "path": notes })).await;
    assert_eq!(plain.default_branch, None);

    let started: Project = client
        .result("project.init", json!({ "project": plain.id }))
        .await;
    assert_eq!(started.default_branch.as_deref(), Some("main"));
    assert_eq!(git(&started.path, &["ls-files"]), "todo.md");
}

#[tokio::test]
async fn a_clone_lands_in_a_free_folder_and_becomes_a_project() {
    let running = daemon(None, LONG_IDLE).await;
    let mut client = Client::connect(&running.home).await;
    let origin = git_repo(&running.dir.path().join("origin"));
    let parent = running.dir.path().join("projects");
    fs::create_dir_all(parent.join("repo")).expect("a folder already named repo");

    let cloned: Project = client
        .result(
            "project.clone",
            json!({ "clone": "c1", "source": format!("file://{}", origin.display()), "parent": parent }),
        )
        .await;

    assert_eq!(cloned.name, "repo-2");
    assert_eq!(git(&cloned.path, &["log", "--format=%s"]), "first");

    let bad = client
        .call(
            "project.clone",
            json!({ "clone": "c2", "source": "not a repo", "parent": parent }),
        )
        .await
        .outcome;
    assert_eq!(
        refusal(bad),
        "“not a repo” isn't a repository address or owner/name"
    );
}

#[tokio::test]
async fn the_first_run_check_says_an_agent_is_signed_out() {
    let (running, _user) = with_home(Some(SIGNED_OUT_CLAUDE)).await;
    let mut client = Client::connect(&running.home).await;

    let readiness: Readiness = client.result("setup.check", json!({})).await;
    let claude = readiness
        .providers
        .iter()
        .find(|each| each.provider == Provider::Claude)
        .expect("Claude is checked");
    assert_eq!(
        (
            claude.version.as_deref(),
            claude.signed_in,
            claude.account.as_deref()
        ),
        (Some("2.1.0"), SignIn::No, None)
    );
    assert_eq!(claude.fit, Fit::Works);
    assert!(readiness.github.is_some(), "GitHub is checked on first run");
}

#[tokio::test]
async fn an_agent_too_old_for_ferro_says_so_and_updates_the_copy_ferro_runs() {
    let old = SIGNED_OUT_CLAUDE.replace("2.1.0 (Claude Code)", "1.0.0 (Claude Code)");
    let (running, user) = with_home(Some(&old)).await;
    let mut client = Client::connect(&running.home).await;

    let readiness: Readiness = client.result("setup.check", json!({})).await;
    let claude = readiness
        .providers
        .into_iter()
        .find(|each| each.provider == Provider::Claude)
        .expect("Claude is checked");
    let program = user.path().join("claude").to_string_lossy().into_owned();
    assert_eq!(
        (claude.fit, claude.path.as_deref()),
        (
            Fit::TooOld {
                minimum: "2.1.0".to_owned()
            },
            Some(program.as_str())
        )
    );

    let size = json!({ "cols": 80, "rows": 24 });
    let update: Terminal = client
        .result("setup.run", json!({ "step": "updateClaude", "size": size }))
        .await;
    assert_eq!(update.command, format!("'{program}' update"));

    let sign_in: Terminal = client
        .result("setup.run", json!({ "step": "signInClaude", "size": size }))
        .await;
    assert_eq!(sign_in.command, format!("'{program}' auth login"));
    let install: Terminal = client
        .result("setup.run", json!({ "step": "installCodex", "size": size }))
        .await;
    assert!(
        install.command.ends_with("' install-cli codex"),
        "{}",
        install.command
    );
}

/// A session file of the kind each agent CLI keeps, saying it ran in `cwd`.
fn session(file: &Path, header: &str, cwd: &Path) {
    fs::create_dir_all(file.parent().expect("a folder")).expect("session folder");
    let cwd = serde_json::to_string(cwd).expect("a path");
    fs::write(
        file,
        format!("{header}\n{{\"type\":\"user\",\"cwd\":{cwd}}}\n"),
    )
    .expect("a session");
}

#[tokio::test]
async fn the_first_run_suggests_folders_agents_worked_in_with_worktrees_folded_in() {
    // Outside the temporary folder, which suggestions leave out. It's inside Ferro's own
    // repository, so a plain folder here would count as Ferro's; unit tests cover those.
    let user = tempfile::tempdir_in(env!("CARGO_TARGET_TMPDIR")).expect("a home for the user");
    let running = start(Options {
        idle_timeout: LONG_IDLE,
        user_home: Some(user.path().to_path_buf()),
        ..Options::default()
    })
    .await;
    let mut client = Client::connect(&running.home).await;
    let home = user.path();
    let app = repo_named(home, "app");
    let worktree = home.join("app-fix");
    git(
        &app,
        &[
            "worktree",
            "add",
            "--quiet",
            "-b",
            "fix",
            worktree.to_str().expect("utf-8"),
        ],
    );
    let site = repo_named(home, "site");
    fs::create_dir_all(app.join("src")).expect("a subfolder");
    let claude = home.join(".claude/projects");
    let codex = home.join(".codex/sessions/2026/12/10");
    session(
        &claude.join("app/1.jsonl"),
        r#"{"type":"mode"}"#,
        &app.join("src"),
    );
    session(&claude.join("app/2.jsonl"), r#"{"type":"mode"}"#, &worktree);
    session(
        &codex.join("rollout-1.jsonl"),
        r#"{"type":"session_meta"}"#,
        &app,
    );
    session(&claude.join("site/4.jsonl"), r#"{"type":"mode"}"#, &site);
    session(
        &claude.join("gone/5.jsonl"),
        r#"{"type":"mode"}"#,
        &home.join("gone"),
    );
    session(&claude.join("home/6.jsonl"), r#"{"type":"mode"}"#, home);
    let _: Project = client.result("project.add", json!({ "path": site })).await;

    let suggested: Vec<ProjectSuggestion> = client.result("project.suggest", Value::Null).await;

    let found: Vec<(&str, u32, u32)> = suggested
        .iter()
        .map(|each| (each.name.as_str(), each.sessions, each.recent))
        .collect();
    assert_eq!(found, [("app", 3, 3)]);
    assert!(suggested[0].git, "app is a repository");
    assert_eq!(
        suggested[0].path,
        fs::canonicalize(&app).expect("app exists")
    );
}
