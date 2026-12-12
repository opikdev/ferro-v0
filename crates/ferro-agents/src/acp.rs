mod parse;

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use ferro_protocol::{AgentCommand, AgentRequest, Answer, Effort, ProviderModel};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt as _, BufReader};
use tokio::process::{ChildStdout, Command};
use tokio::sync::mpsc;

use self::parse::{OptionKind, Output, Parser, PendingRequest};
use crate::catalog;
use crate::process::{Process, json_lines, lock};
use crate::{AgentEvent, Mode, Resume, SessionError, SessionParams, ToolServer, stderr};

const PROTOCOL_VERSION: u64 = 1;
const CLIENT_NAME: &str = "ferro";
/// The JSON-RPC code for a method the client doesn't implement.
const METHOD_NOT_FOUND: i64 = -32601;

/// One conversation with an agent that speaks the Agent Client Protocol over stdio, such as
/// Antigravity CLI's `agy acp`. Permission prompts arrive as `session/request_permission`
/// requests that wait for Ferro's answer.
pub struct AcpSession {
    _process: Process,
    state: Arc<Mutex<State>>,
}

struct State {
    rpc: Rpc,
    mode: Mode,
    model: Option<String>,
    effort: Option<Effort>,
    cwd: String,
    /// The MCP servers every session gets: Ferro's tools, when it gives any.
    mcp_servers: Value,
    /// The agent's session, once `session/new` or `session/resume` answers.
    session: Option<String>,
    /// A prompt is running; its response ends the turn.
    prompting: bool,
    /// Prompts sent before the session was ready.
    queued: Vec<String>,
    pending: HashMap<String, PendingRequest>,
    /// Instructions the first prompt of a new session carries, since ACP has no place for them.
    instructions: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Purpose {
    Initialize,
    NewSession,
    ResumeSession,
    Prompt,
    Other,
}

struct Rpc {
    input: mpsc::UnboundedSender<Value>,
    next_id: u64,
    purposes: HashMap<u64, Purpose>,
}

impl Rpc {
    fn write(&self, message: Value) -> Result<(), SessionError> {
        self.input.send(message).map_err(|_| SessionError::Stopped)
    }

    fn request(
        &mut self,
        purpose: Purpose,
        method: &str,
        params: &Value,
    ) -> Result<(), SessionError> {
        self.next_id += 1;
        self.purposes.insert(self.next_id, purpose);
        self.write(
            json!({ "jsonrpc": "2.0", "id": self.next_id, "method": method, "params": params }),
        )
    }

    fn notify(&self, method: &str, params: &Value) -> Result<(), SessionError> {
        self.write(json!({ "jsonrpc": "2.0", "method": method, "params": params }))
    }

    fn respond(&self, id: &Value, result: &Value) -> Result<(), SessionError> {
        self.write(json!({ "jsonrpc": "2.0", "id": id, "result": result }))
    }
}

impl AcpSession {
    /// Starts the agent's ACP server and reports what it does to `events`, ending with
    /// `AgentEvent::Exited`.
    ///
    /// # Errors
    ///
    /// `SessionError::Spawn` when the process can't start.
    pub async fn start(
        params: SessionParams,
        events: mpsc::UnboundedSender<AgentEvent>,
    ) -> Result<Self, SessionError> {
        let mut command = Command::new(&params.program);
        command.arg("acp").current_dir(&params.cwd);
        if params.mode == Mode::FullAccess {
            command.arg("--dangerously-skip-permissions");
        }
        let (process, pipes) = Process::spawn(command).await?;
        let mut rpc = Rpc {
            input: json_lines(pipes.stdin),
            next_id: 0,
            purposes: HashMap::new(),
        };
        rpc.request(Purpose::Initialize, "initialize", &initialize_params())?;
        let state = Arc::new(Mutex::new(State {
            rpc,
            mode: params.mode,
            model: params.model,
            effort: params.effort,
            cwd: params.cwd.to_string_lossy().into_owned(),
            mcp_servers: mcp_servers(params.tools.as_ref()),
            session: None,
            prompting: false,
            queued: Vec::new(),
            pending: HashMap::new(),
            instructions: params.instructions,
        }));
        tokio::spawn(
            Reader {
                state: Arc::clone(&state),
                events,
                parser: Parser::default(),
                resume: match params.resume {
                    Some(Resume::Continue(id)) => Some(id),
                    Some(Resume::Fork(_)) | None => None,
                },
            }
            .run(pipes.stdout, stderr::tail(pipes.stderr)),
        );
        Ok(Self {
            _process: process,
            state,
        })
    }

    /// Starts a turn.
    ///
    /// # Errors
    ///
    /// `SessionError::Stopped` once the agent has exited.
    pub fn send(&mut self, prompt: &str) -> Result<(), SessionError> {
        lock(&self.state).prompt(prompt.to_owned())
    }

    /// Stops the running turn, which then ends as interrupted.
    ///
    /// # Errors
    ///
    /// `SessionError::Stopped` once the agent has exited.
    pub fn interrupt(&mut self) -> Result<(), SessionError> {
        let mut state = lock(&self.state);
        let Some(session) = state.session.clone() else {
            return Ok(());
        };
        // ACP has every waiting permission request answered as cancelled.
        for (_, pending) in std::mem::take(&mut state.pending) {
            state.rpc.respond(
                &pending.rpc_id,
                &json!({ "outcome": { "outcome": "cancelled" } }),
            )?;
        }
        state
            .rpc
            .notify("session/cancel", &json!({ "sessionId": session }))
    }

    /// Answers a permission request the agent is waiting on.
    ///
    /// # Errors
    ///
    /// `SessionError::NotWaiting` when the agent isn't waiting on `request`, and
    /// `SessionError::Stopped` once it has exited.
    pub fn answer(&mut self, request: &AgentRequest, answer: &Answer) -> Result<(), SessionError> {
        let mut state = lock(&self.state);
        let pending = state
            .pending
            .remove(&request.id)
            .ok_or(SessionError::NotWaiting)?;
        let wanted = match answer {
            Answer::Allow => [OptionKind::AllowOnce, OptionKind::AllowOnce],
            Answer::AllowAlways => [OptionKind::AllowAlways, OptionKind::AllowOnce],
            Answer::Deny | Answer::Answers { .. } => {
                [OptionKind::RejectOnce, OptionKind::RejectOnce]
            }
        };
        let outcome = wanted
            .iter()
            .find_map(|kind| pending.options.get(kind))
            .map_or_else(
                || json!({ "outcome": "cancelled" }),
                |option| json!({ "outcome": "selected", "optionId": option }),
            );
        state
            .rpc
            .respond(&pending.rpc_id, &json!({ "outcome": outcome }))
    }

    /// # Errors
    ///
    /// `SessionError::Stopped` once the agent has exited.
    pub fn set_mode(&mut self, mode: Mode) -> Result<(), SessionError> {
        let mut state = lock(&self.state);
        state.mode = mode;
        state.apply_mode()
    }
}

impl State {
    fn prompt(&mut self, prompt: String) -> Result<(), SessionError> {
        let Some(session) = self.session.clone() else {
            self.queued.push(prompt);
            return Ok(());
        };
        self.prompting = true;
        let text = match self.instructions.take() {
            Some(instructions) => {
                format!("<instructions>\n{instructions}\n</instructions>\n\n{prompt}")
            }
            None => prompt,
        };
        let params = json!({ "sessionId": session, "prompt": [{ "type": "text", "text": text }] });
        self.rpc.request(Purpose::Prompt, "session/prompt", &params)
    }

    fn new_session(&mut self) -> Result<(), SessionError> {
        let params = json!({ "cwd": self.cwd, "mcpServers": self.mcp_servers });
        self.rpc
            .request(Purpose::NewSession, "session/new", &params)
    }

    fn apply_mode(&mut self) -> Result<(), SessionError> {
        let Some(session) = self.session.clone() else {
            return Ok(());
        };
        let params = json!({ "sessionId": session, "modeId": mode_id(self.mode) });
        self.rpc
            .request(Purpose::Other, "session/set_mode", &params)
    }

    /// Sets up a session that just opened, then runs what was waiting for it.
    fn opened(&mut self, session: &str) -> Result<(), SessionError> {
        self.session = Some(session.to_owned());
        self.apply_mode()?;
        if let Some(model) = &self.model {
            let params = json!({ "sessionId": session, "modelId": model_id(model, self.effort) });
            self.rpc
                .request(Purpose::Other, "session/set_model", &params)?;
        }
        std::mem::take(&mut self.queued)
            .into_iter()
            .try_for_each(|prompt| self.prompt(prompt))
    }
}

struct Reader {
    state: Arc<Mutex<State>>,
    events: mpsc::UnboundedSender<AgentEvent>,
    parser: Parser,
    resume: Option<String>,
}

impl Reader {
    async fn run(mut self, stdout: ChildStdout, stderr: tokio::task::JoinHandle<String>) {
        let mut lines = BufReader::new(stdout).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            if let Ok(message) = serde_json::from_str::<Value>(&line) {
                self.message(&message);
            }
        }
        let stderr = stderr.await.unwrap_or_default();
        self.emit(AgentEvent::Exited {
            error: (!stderr.is_empty()).then_some(stderr),
        });
    }

    fn message(&mut self, message: &Value) {
        if message["method"].is_null() {
            self.response(message);
            return;
        }
        for output in self.parser.message(message) {
            match output {
                Output::Event(event) => self.emit(event),
                Output::Pending(request) => {
                    lock(&self.state)
                        .pending
                        .insert(request.id.clone(), request);
                }
                Output::Unsupported(id) => {
                    let error = json!({ "jsonrpc": "2.0", "id": id, "error": { "code": METHOD_NOT_FOUND, "message": "Ferro can't answer this request" } });
                    lock(&self.state).rpc.write(error).ok();
                }
            }
        }
    }

    fn response(&mut self, message: &Value) {
        let mut state = lock(&self.state);
        let purpose = message["id"]
            .as_u64()
            .and_then(|id| state.rpc.purposes.remove(&id))
            .unwrap_or(Purpose::Other);
        let error = message["error"]["message"].as_str().map(str::to_owned);
        let result = &message["result"];
        let outcome = match (purpose, error) {
            (Purpose::Initialize, None) => match self.resume.clone() {
                Some(session) => {
                    let params = json!({ "sessionId": session, "cwd": state.cwd, "mcpServers": state.mcp_servers });
                    state
                        .rpc
                        .request(Purpose::ResumeSession, "session/resume", &params)
                        .map_err(|error| error.to_string())
                }
                None => state.new_session().map_err(|error| error.to_string()),
            },
            (Purpose::ResumeSession, Some(_)) => {
                self.resume = None;
                drop(state);
                self.emit(AgentEvent::SessionLost);
                lock(&self.state)
                    .new_session()
                    .map_err(|error| error.to_string())
            }
            // `session/resume` keeps the id it was given.
            (Purpose::ResumeSession, None) => match self.resume.take() {
                // The resumed conversation already began with them.
                Some(session) => {
                    state.instructions = None;
                    state.opened(&session).map_err(|error| error.to_string())
                }
                None => Ok(()),
            },
            (Purpose::NewSession, None) => match result["sessionId"].as_str() {
                Some(session) => {
                    self.emit(AgentEvent::Session(session.to_owned()));
                    state.opened(session).map_err(|error| error.to_string())
                }
                None => Err("The agent didn't open a session.".to_owned()),
            },
            (Purpose::Prompt, error) => {
                state.prompting = false;
                drop(state);
                for event in self.parser.turn_ended(result, error) {
                    self.emit(event);
                }
                Ok(())
            }
            (Purpose::Initialize | Purpose::NewSession, Some(error)) => Err(error),
            (Purpose::Other, _) => Ok(()),
        };
        if let Err(error) = outcome {
            for event in self.parser.turn_ended(&Value::Null, Some(error)) {
                self.emit(event);
            }
        }
    }

    fn emit(&self, event: AgentEvent) {
        // The session's owner stopped listening; the session itself is about to drop.
        self.events.send(event).ok();
    }
}

/// The models the agent offers the signed-in account, from a short-lived session.
///
/// # Errors
///
/// When the agent can't start or won't open a session.
pub(crate) async fn models(program: &Path) -> Result<Vec<ProviderModel>, String> {
    const NEW_SESSION_ID: u64 = 2;
    let cwd = std::env::temp_dir();
    let mut command = Command::new(program);
    command.arg("acp").current_dir(&cwd);
    let (_process, pipes) = Process::spawn(command)
        .await
        .map_err(|error| error.to_string())?;
    let input = json_lines(pipes.stdin);
    let send = |message: Value| {
        input
            .send(message)
            .map_err(|_| "the agent closed early".to_owned())
    };
    send(
        json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": initialize_params() }),
    )?;
    send(
        json!({ "jsonrpc": "2.0", "id": NEW_SESSION_ID, "method": "session/new", "params": { "cwd": cwd, "mcpServers": [] } }),
    )?;
    let mut lines = BufReader::new(pipes.stdout).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        let Ok(message) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if message["id"].as_u64() != Some(NEW_SESSION_ID) || !message["method"].is_null() {
            continue;
        }
        if let Some(error) = message["error"]["message"].as_str() {
            return Err(error.to_owned());
        }
        let models = &message["result"]["models"];
        let list = model_list(
            &models["availableModels"],
            models["currentModelId"].as_str(),
        );
        if let Some(session) = message["result"]["sessionId"].as_str() {
            send(json!({ "jsonrpc": "2.0", "id": 3, "method": "session/close", "params": { "sessionId": session } })).ok();
        }
        return Ok(list);
    }
    Err("the agent closed before opening a session".to_owned())
}

/// How long to wait, once a session opens, for the agent to say its commands.
const COMMANDS_WAIT: Duration = Duration::from_secs(3);

/// The commands the agent offers in `cwd`, which it sends once a session opens there.
///
/// # Errors
///
/// When the agent can't start or won't open a session.
fn mcp_servers(tools: Option<&ToolServer>) -> Value {
    let servers: Vec<Value> = tools
        .into_iter()
        .map(|tools| {
            let env: Vec<Value> = tools
                .env
                .iter()
                .map(|(name, value)| json!({ "name": name, "value": value }))
                .collect();
            json!({ "name": tools.name, "command": tools.command, "args": tools.args, "env": env })
        })
        .collect();
    Value::Array(servers)
}

pub(crate) async fn commands(program: &Path, cwd: &Path) -> Result<Vec<AgentCommand>, String> {
    const NEW_SESSION_ID: u64 = 2;
    let mut command = Command::new(program);
    command.arg("acp").current_dir(cwd);
    let (_process, pipes) = Process::spawn(command)
        .await
        .map_err(|error| error.to_string())?;
    let input = json_lines(pipes.stdin);
    for message in [
        json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": initialize_params() }),
        json!({ "jsonrpc": "2.0", "id": NEW_SESSION_ID, "method": "session/new", "params": { "cwd": cwd, "mcpServers": [] } }),
    ] {
        input
            .send(message)
            .map_err(|_| "the agent closed early".to_owned())?;
    }
    let mut lines = BufReader::new(pipes.stdout).lines();
    let read = async {
        while let Ok(Some(line)) = lines.next_line().await {
            let Ok(message) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            if message["id"].as_u64() == Some(NEW_SESSION_ID) {
                if let Some(error) = message["error"]["message"].as_str() {
                    return Err(error.to_owned());
                }
                continue;
            }
            let update = &message["params"]["update"];
            if update["sessionUpdate"] == "available_commands_update" {
                return Ok(catalog::acp(&update["availableCommands"]));
            }
        }
        Err("the agent closed before opening a session".to_owned())
    };
    // An agent with no commands never says so, so going quiet means none.
    tokio::time::timeout(COMMANDS_WAIT, read)
        .await
        .unwrap_or_else(|_| Ok(Vec::new()))
}

/// Antigravity lists each effort as a model of its own, `gemini-4-hydrogen-high` named
/// "Gemini 4 Hydrogen (High)", so those fold into one model with efforts. The agent's current
/// model goes first.
fn model_list(available: &Value, current: Option<&str>) -> Vec<ProviderModel> {
    let mut list: Vec<ProviderModel> = Vec::new();
    for model in available.as_array().into_iter().flatten() {
        let Some(id) = model["modelId"].as_str() else {
            continue;
        };
        let name = model["name"].as_str().unwrap_or(id);
        let split = id.rsplit_once('-').and_then(|(base, effort)| {
            let effort: Effort = effort.parse().ok()?;
            let name = name.strip_suffix(')')?.rsplit_once(" (")?.0;
            Some((base, name, effort))
        });
        let (base, name, effort) = match split {
            Some((base, name, effort)) => (base, name, Some(effort)),
            None => (id, name, None),
        };
        let is_current = current == Some(id);
        let at = if let Some(at) = list.iter().position(|known| known.id == base) {
            at
        } else {
            list.push(ProviderModel {
                id: base.to_owned(),
                name: name.to_owned(),
                description: model["description"].as_str().map(str::to_owned),
                efforts: Vec::new(),
                default_effort: None,
            });
            list.len() - 1
        };
        if let Some(effort) = effort {
            list[at].efforts.push(effort);
            if is_current {
                list[at].default_effort = Some(effort);
            }
        }
        if is_current {
            list[..=at].rotate_right(1);
        }
    }
    for model in &mut list {
        model.efforts.sort_unstable();
    }
    list
}

/// The id the agent takes for a model at an effort, undoing the fold in `model_list`.
fn model_id(model: &str, effort: Option<Effort>) -> String {
    effort.map_or_else(
        || model.to_owned(),
        |effort| format!("{model}-{}", effort.as_str()),
    )
}

fn initialize_params() -> Value {
    json!({
        "protocolVersion": PROTOCOL_VERSION,
        // Ferro gives the agent no file or terminal access of its own; the agent uses its own.
        "clientCapabilities": { "fs": { "readTextFile": false, "writeTextFile": false }, "terminal": false },
        "clientInfo": { "name": CLIENT_NAME, "version": env!("CARGO_PKG_VERSION") },
    })
}

/// Ferro's mode as Antigravity's session mode; Full access is a flag at start instead.
const fn mode_id(mode: Mode) -> &'static str {
    match mode {
        Mode::Ask => "default",
        Mode::AcceptEdits => "accept-edits",
        Mode::Auto | Mode::FullAccess => "auto",
        Mode::Plan => "plan",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn efforts_listed_as_models_fold_into_one_with_the_current_first() {
        let available = json!([
            { "modelId": "gemini-4-hydrogen-high", "name": "Gemini 4 Hydrogen (High)" },
            { "modelId": "gemini-4-hydrogen-low", "name": "Gemini 4 Hydrogen (Low)" },
            { "modelId": "gemini-4-flash", "name": "Gemini 4 Flash" },
        ]);
        let list = model_list(&available, Some("gemini-4-flash"));
        assert_eq!(
            list,
            [
                ProviderModel {
                    id: "gemini-4-flash".into(),
                    name: "Gemini 4 Flash".into(),
                    description: None,
                    efforts: Vec::new(),
                    default_effort: None,
                },
                ProviderModel {
                    id: "gemini-4-hydrogen".into(),
                    name: "Gemini 4 Hydrogen".into(),
                    description: None,
                    efforts: vec![Effort::Low, Effort::High],
                    default_effort: None,
                },
            ]
        );
        assert_eq!(
            model_id("gemini-4-hydrogen", Some(Effort::Low)),
            "gemini-4-hydrogen-low"
        );
        assert_eq!(model_id("gemini-4-flash", None), "gemini-4-flash");
    }
}
