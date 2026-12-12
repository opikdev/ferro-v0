//! A daemon in a temp folder, and a client that keeps notifications apart from replies.

#![allow(dead_code, reason = "each test file uses part of it")]

use std::collections::VecDeque;
use std::fs;
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use ferro_protocol::{
    EventBody, ItemKind, Notification, Outcome, Project, PromptSource, Provider, Request,
    RequestId, Response, Thread, ThreadEvent, ThreadState,
};
use ferrod::{Home, Options, RunError};
use futures_util::{SinkExt as _, StreamExt as _};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tempfile::TempDir;
use tokio::net::UnixStream;
use tokio::sync::oneshot;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{WebSocketStream, client_async};

pub const LONG_IDLE: Duration = Duration::from_secs(60);
pub const SHORT_IDLE: Duration = Duration::from_millis(100);
pub const WAIT: Duration = Duration::from_secs(10);
const POLL: Duration = Duration::from_millis(10);
const DAEMON_WORKERS: usize = 2;

pub struct Running {
    pub dir: TempDir,
    pub home: Home,
    pub task: Task,
}

/// A daemon on a provider of its own, so that crashing it takes every task it spawned along.
/// Aborting only `run`'s future would leave the old daemon's connections, turns and schedulers
/// alive in the test process, writing to the home the restarted daemon is recovering.
pub struct Task {
    crash: oneshot::Sender<()>,
    ended: oneshot::Receiver<Result<(), RunError>>,
    exited: Arc<AtomicBool>,
    thread: std::thread::JoinHandle<()>,
}

impl Task {
    fn start(home: Home, options: Options) -> Self {
        let (crash, crashed) = oneshot::channel();
        let (report, ended) = oneshot::channel();
        let exited = Arc::new(AtomicBool::new(false));
        let thread = std::thread::spawn({
            let exited = Arc::clone(&exited);
            move || {
                let runtime = tokio::runtime::Builder::new_multi_thread()
                    .worker_threads(DAEMON_WORKERS)
                    .enable_all()
                    .build()
                    .expect("a runtime for the daemon");
                let outcome = runtime.block_on(async {
                    tokio::select! {
                        outcome = ferrod::run(&home, options) => Some(outcome),
                        _ = crashed => None,
                    }
                });
                exited.store(true, Ordering::SeqCst);
                if let Some(outcome) = outcome {
                    let _ = report.send(outcome);
                }
                runtime.shutdown_background();
            }
        });
        Self {
            crash,
            ended,
            exited,
            thread,
        }
    }

    pub fn is_finished(&self) -> bool {
        self.exited.load(Ordering::SeqCst)
    }

    /// Stops the daemon as a crash would, and returns once nothing of it is left running.
    pub async fn crash(self) {
        let _ = self.crash.send(());
        tokio::task::spawn_blocking(move || self.thread.join().expect("daemon thread"))
            .await
            .expect("joining the daemon thread");
    }

    /// Waits for the daemon to end by itself.
    pub async fn ended(self) -> Result<(), RunError> {
        self.ended.await.expect("the daemon reports how it ended")
    }
}

/// A daemon with Claude Code replaced by `claude`, a shell script, when given.
pub async fn daemon(claude: Option<&str>, idle_timeout: Duration) -> Running {
    let (dir, home) = temp_home();
    let providers = claude
        .map(|script| (Provider::Claude, fake_claude(dir.path(), script)))
        .into_iter()
        .collect();
    spawn(
        dir,
        home,
        Options {
            idle_timeout,
            providers,
            ..Options::default()
        },
    )
    .await
}

pub async fn add_project(client: &mut Client, dir: &Path) -> Project {
    let repo = git_repo(dir);
    client
        .result("project.add", json!({ "path": repo.join(".") }))
        .await
}

/// Trusts the project's setup as it is now, so Ferro runs the commands its files name.
pub async fn trust(client: &mut Client, project: &Project) {
    client
        .result::<Project>(
            "project.setTrust",
            json!({ "project": project.id, "trusted": true }),
        )
        .await;
}

pub async fn create(client: &mut Client, project: &Project, prompt: &str) -> Thread {
    create_on(client, project, prompt, None).await
}

/// Creates a thread that runs down `workflow`'s line.
pub async fn create_on(
    client: &mut Client,
    project: &Project,
    prompt: &str,
    workflow: Option<&str>,
) -> Thread {
    create_from(client, project, prompt, workflow, None).await
}

/// Creates a thread whose worktree starts from the branch `from`, or the default one.
pub async fn create_from(
    client: &mut Client,
    project: &Project,
    prompt: &str,
    workflow: Option<&str>,
    from: Option<&str>,
) -> Thread {
    client
        .result(
            "thread.create",
            json!({ "project": project.id, "prompt": prompt, "provider": "claude", "model": null, "effort": null, "workflow": workflow, "kind": "task", "workIn": "worktree", "from": from }),
        )
        .await
}

/// Creates a goal for the Planner to split into tasks.
pub async fn create_goal(client: &mut Client, project: &Project, prompt: &str) -> Thread {
    client
        .result(
            "thread.create",
            json!({ "project": project.id, "prompt": prompt, "provider": "claude", "model": null, "effort": null, "workflow": null, "kind": "goal", "workIn": "worktree" }),
        )
        .await
}

/// The thread's log, one line per event.
pub async fn log(client: &mut Client, thread: &Thread) -> Vec<String> {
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
        EventBody::TurnStarted { prompt, source, .. } => match source {
            PromptSource::User => format!("started: {prompt}"),
            other => format!(
                "{other:?} fix: {}",
                prompt.lines().next().unwrap_or_default()
            ),
        },
        EventBody::Item { item, .. } => match &item.kind {
            ItemKind::AssistantMessage { text } => format!("reply: {text}"),
            other => format!("item: {other:?}"),
        },
        EventBody::Steered { prompt, .. } => format!("steered: {prompt}"),
        EventBody::Context { .. } => "context".to_owned(),
        EventBody::TurnsRewound { .. } => "rewound".to_owned(),
        EventBody::TurnEnded { status, error, .. } => {
            let status = serde_json::to_value(status).expect("serializes");
            match error {
                Some(error) => format!("ended {}: {error}", status.as_str().expect("a name")),
                None => format!("ended {}", status.as_str().expect("a name")),
            }
        }
        EventBody::SetupRan { result } => {
            format!("setup {}", if result.passed { "passed" } else { "failed" })
        }
        EventBody::SetupUntrusted { .. } => "setup waits for trust".to_owned(),
        EventBody::SetupStarted { .. } => "setup started".to_owned(),
        EventBody::SetupSkipped { .. } => "setup skipped".to_owned(),
        EventBody::ChecksRan { results, .. } => {
            let results: Vec<String> = results
                .iter()
                .map(|check| {
                    format!(
                        "{} {}",
                        check.name,
                        if check.passed { "passed" } else { "failed" }
                    )
                })
                .collect();
            format!("checks: {}", results.join(", "))
        }
        EventBody::Reviewed { verdict } => format!(
            "review {}: {}",
            if verdict.approved {
                "approved"
            } else {
                "wants changes"
            },
            verdict.summary
        ),
        EventBody::Shipped { pr, .. } => match pr {
            Some(pr) => format!("shipped as #{}", pr.number),
            None => "shipped".to_owned(),
        },
        EventBody::CiFinished { checks, .. } => {
            let failed = checks.iter().filter(|check| !check.passed).count();
            format!("ci: {failed} failed")
        }
        EventBody::Merged { into } => format!("merged into {into}"),
        EventBody::LineStopped { reason } => format!("stopped: {reason}"),
        EventBody::Forked { title, .. } => format!("forked from {title}"),
    }
}

pub async fn settled(client: &mut Client, thread: &Thread, state: ThreadState) -> Thread {
    client
        .notification("thread.updated", |updated: &Thread| {
            updated.id == thread.id && updated.state == state
        })
        .await
}

pub fn temp_home() -> (TempDir, Home) {
    let dir = tempfile::Builder::new()
        .prefix("ferrod")
        .tempdir()
        .expect("temp dir");
    let home = Home::new(dir.path().join("home"));
    (dir, home)
}

pub async fn start(options: Options) -> Running {
    let (dir, home) = temp_home();
    spawn(dir, home, options).await
}

pub async fn spawn(dir: TempDir, home: Home, options: Options) -> Running {
    let task = tokio::time::timeout(WAIT, listening(&home, &options))
        .await
        .expect("daemon starts listening");
    Running { dir, home, task }
}

async fn listening(home: &Home, options: &Options) -> Task {
    loop {
        remove_stale_socket(home);
        let task = Task::start(home.clone(), options.clone());
        while !task.is_finished() {
            if UnixStream::connect(home.socket()).await.is_ok() {
                return task;
            }
            tokio::time::sleep(POLL).await;
        }
        // Tests run many daemons in one process: a child another test is forking holds
        // copies of this daemon's lock and socket until it execs. Production runs one.
        match task.ended().await {
            Err(RunError::AlreadyRunning { .. }) => tokio::time::sleep(POLL).await,
            ended => panic!("daemon ended before listening: {ended:?}"),
        }
    }
}

/// An aborted daemon leaves its socket behind; a forked child may still be listening on it.
fn remove_stale_socket(home: &Home) {
    match fs::remove_file(home.socket()) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
            panic!("removing the stale socket: {error}")
        }
        _ => {}
    }
}

pub async fn stopped(running: Running) -> (TempDir, Home) {
    let outcome = tokio::time::timeout(WAIT, running.task.ended())
        .await
        .expect("daemon stops in time");
    outcome.expect("daemon exits cleanly");
    (running.dir, running.home)
}

pub struct Client {
    socket: WebSocketStream<UnixStream>,
    notifications: VecDeque<Notification>,
    next_id: i64,
}

impl Client {
    pub async fn connect(home: &Home) -> Self {
        let stream = UnixStream::connect(home.socket()).await.expect("socket");
        let (socket, _) = client_async("ws://localhost/", stream)
            .await
            .expect("handshake");
        Self {
            socket,
            notifications: VecDeque::new(),
            next_id: 0,
        }
    }

    pub async fn close(mut self) {
        self.socket.close(None).await.expect("close");
    }

    /// Sends raw text and returns the next reply, keeping notifications that arrive first.
    pub async fn send_text(&mut self, text: String) -> Response {
        self.socket
            .send(Message::Text(text.into()))
            .await
            .expect("send");
        loop {
            let message = self.read().await;
            if message.get("method").is_some() {
                self.keep(message);
            } else {
                return serde_json::from_value(message).expect("a response");
            }
        }
    }

    pub async fn call(&mut self, method: &str, params: Value) -> Response {
        self.next_id += 1;
        let request = Request::new(RequestId::Number(self.next_id), method, params);
        self.send_text(serde_json::to_string(&request).expect("request"))
            .await
    }

    /// Calls `method` and returns its result, failing the test on an error.
    pub async fn result<T: DeserializeOwned>(&mut self, method: &str, params: Value) -> T {
        match self.call(method, params).await.outcome {
            Outcome::Result(value) => serde_json::from_value(value).expect("the result's type"),
            Outcome::Error(error) => panic!("{method} failed: {error:?}"),
        }
    }

    /// Waits for a notification `method` whose params satisfy `wanted`, dropping others.
    pub async fn notification<T: DeserializeOwned>(
        &mut self,
        method: &str,
        wanted: impl Fn(&T) -> bool,
    ) -> T {
        tokio::time::timeout(WAIT, async {
            loop {
                let notification = if let Some(kept) = self.notifications.pop_front() {
                    kept
                } else {
                    serde_json::from_value(self.read().await).expect("a notification")
                };
                if notification.method == method
                    && let Ok(params) = serde_json::from_value::<T>(notification.params)
                    && wanted(&params)
                {
                    return params;
                }
            }
        })
        .await
        .unwrap_or_else(|_| panic!("no {method} notification in time"))
    }

    fn keep(&mut self, message: Value) {
        self.notifications
            .push_back(serde_json::from_value(message).expect("a notification"));
    }

    async fn read(&mut self) -> Value {
        loop {
            match self
                .socket
                .next()
                .await
                .expect("a message")
                .expect("a frame")
            {
                Message::Text(text) => return serde_json::from_str(&text).expect("JSON"),
                Message::Ping(_) | Message::Pong(_) => {}
                other => panic!("unexpected frame: {other:?}"),
            }
        }
    }
}

/// A git repository on `main` with one commit.
pub fn git_repo(dir: &Path) -> PathBuf {
    let repo = dir.join("repo");
    fs::create_dir_all(&repo).expect("repo folder");
    fs::write(repo.join("README.md"), "hello\n").expect("a file");
    for args in [
        &["init", "--quiet", "--initial-branch", "main"][..],
        // Ferro commits as the user, so the repository needs someone to commit as.
        &["config", "user.name", "Ferro Test"],
        &["config", "user.email", "ferro@example.com"],
        &["config", "commit.gpgsign", "false"],
        &["add", "README.md"],
        &["commit", "--quiet", "-m", "first"],
    ] {
        git(&repo, args);
    }
    repo
}

pub fn git(dir: &Path, args: &[&str]) -> String {
    let output = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(args)
        .output()
        .expect("git runs");
    assert!(
        output.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8_lossy(&output.stdout).trim().to_owned()
}

/// Writes an executable script to stand in for `claude`.
pub fn fake_claude(dir: &Path, script: &str) -> PathBuf {
    let program = dir.join("claude");
    fs::write(&program, script).expect("writes the script");
    fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).expect("marks it runnable");
    program
}
