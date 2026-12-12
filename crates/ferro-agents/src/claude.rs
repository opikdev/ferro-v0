mod parse;
mod plan;
mod results;
mod steering;
mod tools;

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};

use ferro_protocol::{
    AgentCommand, AgentRequest, Answer, Item, ItemKind, ProviderModel, RequestKind, TurnStatus,
};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt as _, BufReader};
use tokio::process::{ChildStdout, Command};
use tokio::sync::mpsc;
use uuid::Uuid;

use self::parse::{Output, Parser, PendingRequest};
use self::steering::{Steering, TurnEnd};
use crate::catalog;
use crate::process::{Process, json_lines, lock};
use crate::{AgentEvent, Mode, Resume, SessionError, SessionParams, ToolServer, Untrusted, stderr};

/// Set by a Claude Code that runs Ferro, which would make the agent's `claude` think it's nested.
const HOST_VARIABLES: [&str; 2] = ["CLAUDECODE", "CLAUDE_CODE_SESSION_ID"];
const CANCEL_REQUEST: &str = "ferro-cancel";
const NO_BACKGROUND_TASKS: &str = "CLAUDE_CODE_DISABLE_BACKGROUND_TASKS";
/// Headless Claude has no plan tool otherwise, so a thread would never show its plan.
const PLAN_TOOLS: &str = "CLAUDE_CODE_ENABLE_TODO_TOOLS";

type Pending = Arc<Mutex<HashMap<String, PendingRequest>>>;

/// One Claude Code conversation, held open in a headless `claude` that speaks stream-json both
/// ways. Permission prompts arrive as `can_use_tool` control requests, the protocol the Claude
/// Agent SDK uses. Dropping it stops Claude and every command it started.
pub struct ClaudeSession {
    _process: Process,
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
        // A fork gets its own id now, so the messages sent before Claude says it are right.
        let session_id = match &params.resume {
            Some(Resume::Continue(id)) => id.clone(),
            Some(Resume::Fork(_)) | None => Uuid::new_v4().to_string(),
        };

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
        if let Some(effort) = params.effort {
            command.args(["--effort", effort.as_str()]);
        }
        if let Some(instructions) = &params.instructions {
            command.args(["--append-system-prompt", instructions]);
        }
        // Claude refuses a folder that isn't there.
        for folder in params.readable.iter().filter(|folder| folder.is_dir()) {
            command.arg("--add-dir").arg(folder);
        }
        if let Some(untrusted) = &params.untrusted {
            command.args(["--settings", &untrusted_settings(untrusted).to_string()]);
        }
        if let Some(tools) = &params.tools {
            // Both options take several values: with `=` neither swallows the next option.
            command.arg(format!("--mcp-config={}", tool_config(tools)));
            command.arg(format!("--allowedTools={}", allowed_tools(tools).join(",")));
        }
        match &params.resume {
            Some(Resume::Continue(id)) => command.args(["--resume", id]),
            Some(Resume::Fork(id)) => command.args([
                "--resume",
                id,
                "--fork-session",
                "--session-id",
                &session_id,
            ]),
            None => command.args(["--session-id", &session_id]),
        };
        for variable in HOST_VARIABLES {
            command.env_remove(variable);
        }
        // A helper left running past its turn would keep editing while the line runs checks.
        command.env(NO_BACKGROUND_TASKS, "1");
        command.env(PLAN_TOOLS, "1");
        command.current_dir(&params.cwd);
        let (process, pipes) = Process::spawn(command).await?;
        let input = json_lines(pipes.stdin);
        let pending = Pending::default();
        let steering = Arc::default();
        tokio::spawn(
            Reader {
                input: input.clone(),
                allowed: params.tools.as_ref().map_or_default(allowed_tools),
                pending: Arc::clone(&pending),
                steering: Arc::clone(&steering),
                events,
            }
            .run(pipes.stdout, stderr::tail(pipes.stderr)),
        );

        let mut session = Self {
            _process: process,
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

/// The models Claude Code offers the signed-in account, from its answer to `initialize`.
///
/// # Errors
///
/// When Claude can't start or closes before answering.
pub(crate) async fn models(program: &Path) -> Result<Vec<ProviderModel>, String> {
    let answer = initialize(program, &std::env::temp_dir()).await?;
    Ok(parse::models(&answer["models"]))
}

/// The commands and skills Claude Code offers in `cwd`, which adds the project's own.
///
/// # Errors
///
/// When Claude can't start or closes before answering.
pub(crate) async fn commands(program: &Path, cwd: &Path) -> Result<Vec<AgentCommand>, String> {
    let answer = initialize(program, cwd).await?;
    Ok(catalog::claude(&answer["commands"]))
}

/// Claude's answer to `initialize` in `cwd`, which costs no turn.
async fn initialize(program: &Path, cwd: &Path) -> Result<Value, String> {
    let mut command = Command::new(program);
    command.args([
        "--print",
        "--verbose",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
    ]);
    for variable in HOST_VARIABLES {
        command.env_remove(variable);
    }
    command.current_dir(cwd);
    let (_process, pipes) = Process::spawn(command)
        .await
        .map_err(|error| error.to_string())?;
    let input = json_lines(pipes.stdin);
    input
        .send(json!({ "type": "control_request", "request_id": "models", "request": { "subtype": "initialize" } }))
        .map_err(|_| "Claude Code closed early".to_owned())?;
    let mut lines = BufReader::new(pipes.stdout).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        let Ok(mut message) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if message["type"] == "control_response" {
            return Ok(message["response"]["response"].take());
        }
    }
    Err("Claude Code closed before it said what it offers".to_owned())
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

/// Reads Claude's output for the session's life.
struct Reader {
    input: mpsc::UnboundedSender<Value>,
    /// Ferro's own tools, which run without asking: in Plan mode Claude asks despite
    /// `--allowedTools`.
    allowed: Vec<String>,
    pending: Pending,
    steering: Arc<Mutex<Steering>>,
    events: mpsc::UnboundedSender<AgentEvent>,
}

impl Reader {
    async fn run(self, stdout: ChildStdout, stderr: tokio::task::JoinHandle<String>) {
        let mut parser = Parser::default();
        let mut lines = BufReader::new(stdout).lines();
        let mut allowed_request = None;
        while let Ok(Some(line)) = lines.next_line().await {
            for output in parser.line(&line) {
                match output {
                    Output::Pending(request) if self.allowed.contains(&request.tool) => {
                        allowed_request = Some(request.id.clone());
                        // Fails only once Claude has exited, which ends this loop.
                        self.input.send(allow(&request)).ok();
                    }
                    Output::Event(AgentEvent::Item(Item {
                        kind: ItemKind::Request(request),
                        ..
                    })) if allowed_request.as_ref() == Some(&request.id) => {}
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

fn cancel_request() -> Value {
    json!({
        "type": "control_request",
        "request_id": CANCEL_REQUEST,
        "request": { "subtype": "interrupt" },
    })
}

/// Turns hooks off, the user's own included since Claude can't tell them apart, and the
/// project's MCP servers and plugins.
fn untrusted_settings(untrusted: &Untrusted) -> Value {
    let plugins: serde_json::Map<String, Value> = untrusted
        .plugins
        .iter()
        .map(|plugin| (plugin.clone(), Value::Bool(false)))
        .collect();
    json!({
        "disableAllHooks": true,
        "enableAllProjectMcpServers": false,
        "disabledMcpjsonServers": untrusted.mcp_servers,
        "enabledPlugins": plugins,
    })
}

fn tool_config(tools: &ToolServer) -> Value {
    let env: serde_json::Map<String, Value> = tools
        .env
        .iter()
        .map(|(name, value)| (name.clone(), Value::String(value.clone())))
        .collect();
    json!({
        "mcpServers": {
            tools.name.as_str(): {
                "type": "stdio",
                "command": tools.command,
                "args": tools.args,
                "env": env,
            },
        },
    })
}

/// The server's tools by the names Claude gives them.
fn allowed_tools(tools: &ToolServer) -> Vec<String> {
    tools
        .tools
        .iter()
        .map(|tool| format!("mcp__{}__{tool}", tools.name))
        .collect()
}

fn allow(request: &PendingRequest) -> Value {
    json!({
        "type": "control_response",
        "response": {
            "subtype": "success",
            "request_id": request.id,
            "response": { "behavior": "allow", "updatedInput": request.input },
        },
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
