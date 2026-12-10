mod parse;
mod steering;
mod tools;

use std::collections::HashMap;
use std::io;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use ferro_protocol::{AgentRequest, Answer, RequestKind, TurnStatus};
use nix::sys::signal::{Signal, killpg};
use nix::unistd::Pid;
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt as _, AsyncWriteExt as _, BufReader};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::mpsc;
use uuid::Uuid;

use self::parse::{Output, Parser, PendingRequest};
use self::steering::{Steering, TurnEnd};
use crate::{AgentEvent, Mode, stderr, user_path};

/// Set by a Claude Code that runs Ferro, which would make the agent's `claude` think it's nested.
const HOST_VARIABLES: [&str; 2] = ["CLAUDECODE", "CLAUDE_CODE_SESSION_ID"];
const CANCEL_REQUEST: &str = "ferro-cancel";

type Pending = Arc<Mutex<HashMap<String, PendingRequest>>>;

#[derive(Debug, Clone)]
pub struct SessionParams {
    /// The `claude` binary.
    pub program: PathBuf,
    /// Where the agent works.
    pub cwd: PathBuf,
    pub mode: Mode,
    /// Claude's default when `None`.
    pub model: Option<String>,
    /// The Claude session to carry on, from an earlier `AgentEvent::Session`.
    pub resume: Option<String>,
}

#[derive(Debug, thiserror::Error)]
pub enum SessionError {
    #[error("starting Claude Code: {0}")]
    Spawn(#[from] io::Error),
    #[error("Claude Code has stopped")]
    Stopped,
    #[error("Claude is no longer waiting for this answer")]
    NotWaiting,
}

/// One Claude Code conversation, held open in a headless `claude` that speaks stream-json both
/// ways. Permission prompts arrive as `can_use_tool` control requests, the protocol the Claude
/// Agent SDK uses. Dropping it stops Claude and every command it started.
pub struct ClaudeSession {
    group: Pid,
    /// Set once Claude is reaped, after which its pid may belong to someone else.
    exited: Arc<AtomicBool>,
    input: mpsc::UnboundedSender<Value>,
    session_id: String,
    pending: Pending,
    steering: Arc<Mutex<Steering>>,
    requests_sent: u64,
}

impl ClaudeSession {
    /// Starts `claude` and reports what it does to `events`, ending with `AgentEvent::Exited`.
    ///
    /// # Errors
    ///
    /// `SessionError::Spawn` when the process can't start.
    pub async fn start(
        params: SessionParams,
        events: mpsc::UnboundedSender<AgentEvent>,
    ) -> Result<Self, SessionError> {
        let path = tokio::task::spawn_blocking(user_path)
            .await
            .map_err(io::Error::other)?;
        let session_id = params
            .resume
            .clone()
            .unwrap_or_else(|| Uuid::new_v4().to_string());

        let mut command = Command::new(&params.program);
        command
            .args([
                "--print",
                "--verbose",
                "--input-format",
                "stream-json",
                "--output-format",
                "stream-json",
                "--include-partial-messages",
                // Echoes each message as Claude takes it, which is how a steer is seen landing.
                "--replay-user-messages",
                "--permission-prompt-tool",
                "stdio",
                // Makes Full access available to switch to later; the mode below still rules.
                "--allow-dangerously-skip-permissions",
            ])
            .args(["--permission-mode", permission_mode(params.mode)]);
        if let Some(model) = &params.model {
            command.args(["--model", model]);
        }
        match &params.resume {
            Some(id) => command.args(["--resume", id]),
            None => command.args(["--session-id", &session_id]),
        };
        for variable in HOST_VARIABLES {
            command.env_remove(variable);
        }
        let mut child = command
            .current_dir(&params.cwd)
            .env("PATH", path)
            // Its own group, so stopping it stops the commands it runs too.
            .process_group(0)
            .kill_on_drop(true)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()?;
        let (Some(stdin), Some(stdout), Some(stderr), Some(group)) = (
            child.stdin.take(),
            child.stdout.take(),
            child.stderr.take(),
            child.id().and_then(|pid| i32::try_from(pid).ok()),
        ) else {
            unreachable!("every stream was piped and the child hasn't been waited on");
        };
        let group = Pid::from_raw(group);
        let exited = Arc::new(AtomicBool::new(false));
        tokio::spawn(supervise(child, group, Arc::clone(&exited)));

        let (input, outbox) = mpsc::unbounded_channel();
        tokio::spawn(write_lines(stdin, outbox));
        let pending = Pending::default();
        let steering = Arc::default();
        tokio::spawn(
            Reader {
                input: input.clone(),
                pending: Arc::clone(&pending),
                steering: Arc::clone(&steering),
                events,
            }
            .run(stdout, stderr::tail(stderr)),
        );

        let mut session = Self {
            group,
            exited,
            input,
            session_id,
            pending,
            steering,
            requests_sent: 0,
        };
        session.control(&json!({ "subtype": "initialize" }))?;
        Ok(session)
    }

    /// Starts a turn.
    ///
    /// # Errors
    ///
    /// `SessionError::Stopped` once Claude has exited.
    pub fn send(&mut self, prompt: &str) -> Result<(), SessionError> {
        let message = self.user_message(prompt);
        self.write(message)
    }

    /// Adds to the running turn. Claude reads it at its next tool call.
    ///
    /// # Errors
    ///
    /// `SessionError::Stopped` once Claude has exited.
    pub fn steer(&mut self, prompt: &str) -> Result<(), SessionError> {
        let uuid = Uuid::new_v4().to_string();
        let mut message = self.user_message(prompt);
        message["uuid"] = uuid.clone().into();
        // Counted before it's written, so its echo can't arrive first.
        lock(&self.steering).sent(uuid);
        self.write(message)
    }

    /// Stops the running turn, which then ends as interrupted.
    ///
    /// # Errors
    ///
    /// `SessionError::Stopped` once Claude has exited.
    pub fn interrupt(&mut self) -> Result<(), SessionError> {
        lock(&self.steering).stop();
        self.control(&json!({ "subtype": "interrupt" }))
    }

    /// Answers a request Claude is waiting on.
    ///
    /// # Errors
    ///
    /// `SessionError::NotWaiting` when Claude isn't waiting on `request`, and
    /// `SessionError::Stopped` once Claude has exited.
    pub fn answer(&mut self, request: &AgentRequest, answer: &Answer) -> Result<(), SessionError> {
        let pending = lock(&self.pending)
            .remove(&request.id)
            .ok_or(SessionError::NotWaiting)?;
        let response = permission_response(&request.kind, &pending, answer);
        self.write(json!({
            "type": "control_response",
            "response": { "subtype": "success", "request_id": pending.id, "response": response },
        }))
    }

    /// # Errors
    ///
    /// `SessionError::Stopped` once Claude has exited.
    pub fn set_mode(&mut self, mode: Mode) -> Result<(), SessionError> {
        self.control(&json!({ "subtype": "set_permission_mode", "mode": permission_mode(mode) }))
    }

    fn write(&self, message: Value) -> Result<(), SessionError> {
        self.input.send(message).map_err(|_| SessionError::Stopped)
    }

    fn control(&mut self, request: &Value) -> Result<(), SessionError> {
        self.requests_sent += 1;
        let id = format!("ferro-{}", self.requests_sent);
        self.write(json!({ "type": "control_request", "request_id": id, "request": request }))
    }

    fn user_message(&self, prompt: &str) -> Value {
        json!({
            "type": "user",
            "message": { "role": "user", "content": prompt },
            "parent_tool_use_id": null,
            "session_id": self.session_id,
        })
    }
}

impl Drop for ClaudeSession {
    fn drop(&mut self) {
        // Here, not in the supervisor: a runtime shutting down cancels tasks before they run.
        if !self.exited.load(Ordering::Acquire) {
            stop(self.group);
        }
    }
}

/// Once Claude exits, stops what it left running: those commands would hold its output open, and
/// no `Exited` would follow.
async fn supervise(mut child: Child, group: Pid, exited: Arc<AtomicBool>) {
    child.wait().await.ok();
    stop(group);
    exited.store(true, Ordering::Release);
}

/// Claude ends an interrupted turn as failed, with a diagnostic meant for its own logs.
fn stopped(end: AgentEvent) -> AgentEvent {
    match end {
        AgentEvent::TurnEnded {
            status: TurnStatus::Failed,
            ..
        } => AgentEvent::TurnEnded {
            status: TurnStatus::Interrupted,
            error: None,
        },
        other => other,
    }
}

fn stop(group: Pid) {
    // Fails only when the group has already gone.
    killpg(group, Signal::SIGKILL).ok();
}

/// Reads Claude's output for the session's life.
struct Reader {
    input: mpsc::UnboundedSender<Value>,
    pending: Pending,
    steering: Arc<Mutex<Steering>>,
    events: mpsc::UnboundedSender<AgentEvent>,
}

impl Reader {
    async fn run(self, stdout: ChildStdout, stderr: tokio::task::JoinHandle<String>) {
        let mut parser = Parser::default();
        let mut lines = BufReader::new(stdout).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            for output in parser.line(&line) {
                match output {
                    Output::Event(event @ AgentEvent::TurnEnded { .. }) => {
                        let end = lock(&self.steering).turn_ended();
                        match end {
                            TurnEnd::Ends => self.emit(event),
                            TurnEnd::Stopped => self.emit(stopped(event)),
                            TurnEnd::Continues => {}
                            TurnEnd::Cancel => {
                                // Fails only once Claude has exited, which ends this loop.
                                self.input.send(cancel_request()).ok();
                            }
                        }
                    }
                    Output::Event(event) => self.emit(event),
                    Output::Pending(request) => {
                        lock(&self.pending).insert(request.id.clone(), request);
                    }
                    Output::Echo(uuid) => lock(&self.steering).echoed(&uuid),
                }
            }
        }
        let stderr = stderr.await.unwrap_or_default();
        self.emit(AgentEvent::Exited {
            error: (!stderr.is_empty()).then_some(stderr),
        });
    }

    fn emit(&self, event: AgentEvent) {
        // The session's owner stopped listening; the session itself is about to drop.
        self.events.send(event).ok();
    }
}

async fn write_lines(mut stdin: ChildStdin, mut outbox: mpsc::UnboundedReceiver<Value>) {
    while let Some(message) = outbox.recv().await {
        let line = format!("{message}\n");
        if stdin.write_all(line.as_bytes()).await.is_err() {
            break;
        }
    }
}

fn lock<T>(shared: &Mutex<T>) -> MutexGuard<'_, T> {
    shared.lock().expect("lock poisoned")
}

fn cancel_request() -> Value {
    json!({
        "type": "control_request",
        "request_id": CANCEL_REQUEST,
        "request": { "subtype": "interrupt" },
    })
}

fn permission_mode(mode: Mode) -> &'static str {
    match mode {
        Mode::Ask => "manual",
        Mode::AcceptEdits => "acceptEdits",
        Mode::Auto => "auto",
        Mode::Plan => "plan",
        Mode::FullAccess => "bypassPermissions",
    }
}

fn permission_response(kind: &RequestKind, pending: &PendingRequest, answer: &Answer) -> Value {
    let allow = |input: &Value| json!({ "behavior": "allow", "updatedInput": input });
    let deny = |message: &str| json!({ "behavior": "deny", "message": message });
    match (kind, answer) {
        (RequestKind::Question { questions }, Answer::Answers { answers }) => {
            let answers: serde_json::Map<String, Value> = questions
                .iter()
                .zip(answers)
                .map(|(question, chosen)| (question.prompt.clone(), chosen.join(", ").into()))
                .collect();
            allow(&json!({ "questions": pending.input["questions"], "answers": answers }))
        }
        (RequestKind::PlanReview { .. }, Answer::Answers { answers }) => {
            deny(&answers.concat().join("\n"))
        }
        (_, Answer::Allow) => allow(&pending.input),
        (_, Answer::AllowAlways) => {
            let mut response = allow(&pending.input);
            if pending.suggestions.is_array() {
                response["updatedPermissions"] = pending.suggestions.clone();
            }
            response
        }
        (_, Answer::Deny | Answer::Answers { .. }) => deny("The user declined this."),
    }
}
