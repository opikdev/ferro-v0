mod items;
mod parse;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use ferro_protocol::{
    AgentCommand, AgentRequest, Answer, Effort, Item, ItemKind, ItemStatus, ProviderModel,
    TurnStatus,
};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt as _, BufReader};
use tokio::process::{ChildStdout, Command};
use tokio::sync::mpsc;

use self::parse::{Output, Parser, PendingKind, PendingRequest};
use crate::catalog;
use crate::process::{Process, json_lines, lock};
use crate::{AgentEvent, Mode, Resume, SessionError, SessionParams, ToolServer, stderr};

const CLIENT_NAME: &str = "ferro";
const CLIENT_TITLE: &str = "Ferro";
/// Codex's code for a method the client doesn't implement.
const METHOD_NOT_FOUND: i64 = -32601;

/// One Codex conversation, held in its own `codex app-server`, which speaks JSON-RPC over stdio.
/// Its approval prompts arrive as server requests that wait for Ferro's answer.
pub struct CodexSession {
    _process: Process,
    state: Arc<Mutex<State>>,
}

/// What the session and its reader both touch.
struct State {
    rpc: Rpc,
    mode: Mode,
    model: Option<String>,
    effort: Option<Effort>,
    cwd: String,
    instructions: Option<String>,
    /// Codex's thread, once `thread/start` or `thread/resume` answers.
    thread: Option<String>,
    /// The running turn, which `turn/interrupt` needs.
    turn: Option<String>,
    /// Prompts sent before the thread was ready.
    queued: Vec<String>,
    /// Messages for the running turn sent before Codex said which turn that is.
    steers: Vec<String>,
    /// Stop was asked for before Codex said which turn is running.
    stopping: bool,
    pending: HashMap<String, PendingRequest>,
}

/// What each request Ferro sent was for, so its response can be acted on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Purpose {
    Initialize,
    StartThread,
    ResumeThread,
    ForkThread,
    StartTurn,
    Steer,
    Other,
}

/// The writing half of the JSON-RPC connection.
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
        self.write(json!({ "id": self.next_id, "method": method, "params": params }))
    }
}

impl CodexSession {
    /// Starts `codex app-server` and reports what it does to `events`, ending with
    /// `AgentEvent::Exited`.
    ///
    /// # Errors
    ///
    /// `SessionError::Spawn` when the process can't start.
    pub async fn start(
        params: SessionParams,
        events: mpsc::UnboundedSender<AgentEvent>,
    ) -> Result<Self, SessionError> {
        let (process, pipes) = Process::spawn(app_server(&params)).await?;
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
            instructions: params.instructions,
            thread: None,
            turn: None,
            queued: Vec::new(),
            steers: Vec::new(),
            stopping: false,
            pending: HashMap::new(),
        }));
        tokio::spawn(
            Reader {
                state: Arc::clone(&state),
                events,
                parser: Parser::default(),
                resume: params.resume,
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
    /// `SessionError::Stopped` once Codex has exited.
    pub fn send(&mut self, prompt: &str) -> Result<(), SessionError> {
        let mut state = lock(&self.state);
        state.stopping = false;
        state.start_turn(prompt.to_owned())
    }

    /// Adds a message to the running turn.
    ///
    /// # Errors
    ///
    /// `SessionError::Stopped` once Codex has exited.
    pub fn steer(&mut self, prompt: &str) -> Result<(), SessionError> {
        let mut state = lock(&self.state);
        let (Some(thread), Some(turn)) = (state.thread.clone(), state.turn.clone()) else {
            state.steers.push(prompt.to_owned());
            return Ok(());
        };
        state.rpc.request(
            Purpose::Steer,
            "turn/steer",
            &steer_params(&thread, &turn, prompt),
        )
    }

    /// Stops the running turn, which then ends as interrupted.
    ///
    /// # Errors
    ///
    /// `SessionError::Stopped` once Codex has exited.
    pub fn interrupt(&mut self) -> Result<(), SessionError> {
        let mut state = lock(&self.state);
        let (Some(thread), Some(turn)) = (state.thread.clone(), state.turn.clone()) else {
            // Codex hasn't said which turn is running; it's stopped as soon as it does.
            state.stopping = true;
            return Ok(());
        };
        state.rpc.request(
            Purpose::Other,
            "turn/interrupt",
            &json!({ "threadId": thread, "turnId": turn }),
        )
    }

    /// Answers a request Codex is waiting on.
    ///
    /// # Errors
    ///
    /// `SessionError::NotWaiting` when Codex isn't waiting on `request`, and
    /// `SessionError::Stopped` once it has exited.
    pub fn answer(&mut self, request: &AgentRequest, answer: &Answer) -> Result<(), SessionError> {
        let mut state = lock(&self.state);
        let pending = state
            .pending
            .remove(&request.id)
            .ok_or(SessionError::NotWaiting)?;
        let result = match (&pending.kind, answer) {
            (PendingKind::Questions(ids), Answer::Answers { answers }) => {
                let answers: serde_json::Map<String, Value> = ids
                    .iter()
                    .zip(answers)
                    .map(|(id, labels)| (id.clone(), json!({ "answers": labels })))
                    .collect();
                json!({ "answers": answers })
            }
            (_, Answer::Allow) => json!({ "decision": "accept" }),
            (_, Answer::AllowAlways) => json!({ "decision": "acceptForSession" }),
            (_, Answer::Deny | Answer::Answers { .. }) => json!({ "decision": "decline" }),
        };
        state
            .rpc
            .write(json!({ "id": pending.rpc_id, "result": result }))
    }

    /// Codex takes permissions with each turn, so a change applies from the next one.
    ///
    /// # Errors
    ///
    /// Never; the signature matches the other agents.
    pub fn set_mode(&mut self, mode: Mode) -> Result<(), SessionError> {
        lock(&self.state).mode = mode;
        Ok(())
    }
}

impl State {
    fn start_turn(&mut self, prompt: String) -> Result<(), SessionError> {
        let Some(thread) = self.thread.clone() else {
            self.queued.push(prompt);
            return Ok(());
        };
        let params = turn_params(
            &thread,
            &prompt,
            self.mode,
            self.model.as_deref(),
            self.effort,
        );
        self.rpc.request(Purpose::StartTurn, "turn/start", &params)
    }

    fn start_thread(&mut self) -> Result<(), SessionError> {
        let (approval, sandbox, _) = permissions(self.mode);
        let params = json!({
            "cwd": self.cwd,
            "model": self.model,
            "approvalPolicy": approval,
            "sandbox": sandbox,
            "developerInstructions": self.instructions,
        });
        self.rpc
            .request(Purpose::StartThread, "thread/start", &params)
    }

    /// Copies `thread` as a new one, which answers as `thread/start` does.
    fn fork_thread(&mut self, thread: &str) -> Result<(), SessionError> {
        let (approval, sandbox, _) = permissions(self.mode);
        let params = json!({
            "threadId": thread,
            "cwd": self.cwd,
            "model": self.model,
            "approvalPolicy": approval,
            "sandbox": sandbox,
            "developerInstructions": self.instructions,
        });
        self.rpc
            .request(Purpose::ForkThread, "thread/fork", &params)
    }
}

/// Reads Codex's messages and acts on them.
struct Reader {
    state: Arc<Mutex<State>>,
    events: mpsc::UnboundedSender<AgentEvent>,
    parser: Parser,
    resume: Option<Resume>,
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
                Output::Event(event) => {
                    if matches!(event, AgentEvent::TurnEnded { .. }) {
                        lock(&self.state).turn = None;
                    }
                    self.emit(event);
                }
                Output::TurnStarted(turn) => {
                    let mut state = lock(&self.state);
                    let stop = std::mem::take(&mut state.stopping);
                    state.turn = Some(turn.clone());
                    if let Some(thread) = state.thread.clone() {
                        for prompt in std::mem::take(&mut state.steers) {
                            let params = steer_params(&thread, &turn, &prompt);
                            // Fails only once Codex has exited, which ends the reader.
                            state
                                .rpc
                                .request(Purpose::Steer, "turn/steer", &params)
                                .ok();
                        }
                    }
                    if stop && let Some(thread) = state.thread.clone() {
                        let params = json!({ "threadId": thread, "turnId": turn });
                        // Fails only once Codex has exited, which ends the reader.
                        state
                            .rpc
                            .request(Purpose::Other, "turn/interrupt", &params)
                            .ok();
                    }
                }
                Output::Pending(request) => {
                    lock(&self.state)
                        .pending
                        .insert(request.id.clone(), request);
                }
                Output::Unsupported(id) => {
                    let error = json!({ "id": id, "error": { "code": METHOD_NOT_FOUND, "message": "Ferro can't answer this request" } });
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
        let outcome = match (purpose, error) {
            (Purpose::Initialize, None) => state
                .rpc
                .write(json!({ "method": "initialized", "params": {} }))
                .and_then(|()| match self.resume.take() {
                    Some(Resume::Continue(thread)) => {
                        let params = json!({
                            "threadId": thread,
                            "cwd": state.cwd,
                            "developerInstructions": state.instructions,
                        });
                        state
                            .rpc
                            .request(Purpose::ResumeThread, "thread/resume", &params)
                    }
                    Some(Resume::Fork(thread)) => state.fork_thread(&thread),
                    None => state.start_thread(),
                })
                .map_err(|error| error.to_string()),
            // A thread Codex no longer has starts over rather than failing the turn.
            (Purpose::ResumeThread | Purpose::ForkThread, Some(_)) => {
                drop(state);
                self.emit(AgentEvent::SessionLost);
                lock(&self.state)
                    .start_thread()
                    .map_err(|error| error.to_string())
            }
            (Purpose::StartThread | Purpose::ResumeThread | Purpose::ForkThread, None) => {
                let thread = message["result"]["thread"]["id"]
                    .as_str()
                    .map(str::to_owned);
                if let Some(thread) = &thread {
                    self.emit(AgentEvent::Session(thread.clone()));
                }
                state.thread = thread;
                std::mem::take(&mut state.queued)
                    .into_iter()
                    .try_for_each(|prompt| state.start_turn(prompt))
                    .map_err(|error| error.to_string())
            }
            (Purpose::StartTurn, Some(error)) => {
                self.emit(AgentEvent::TurnEnded {
                    status: TurnStatus::Failed,
                    error: Some(error),
                });
                Ok(())
            }
            // Without a thread nothing would ever run, so the session ends and the next message
            // starts a new one.
            (Purpose::Initialize | Purpose::StartThread, Some(error)) => Err(error),
            // The turn ended before the message reached it; it goes on without it.
            (Purpose::Steer, Some(error)) => {
                drop(state);
                self.emit(AgentEvent::Item(Item {
                    id: format!("codex-error-{}", message["id"]),
                    status: ItemStatus::Failed,
                    kind: ItemKind::Error {
                        message: format!("Codex didn't take the message: {error}"),
                    },
                }));
                return;
            }
            (Purpose::StartTurn | Purpose::Steer | Purpose::Other, None)
            | (Purpose::Other, Some(_)) => Ok(()),
        };
        if let Err(error) = outcome {
            self.emit(AgentEvent::Item(Item {
                id: format!("codex-error-{}", message["id"]),
                status: ItemStatus::Failed,
                kind: ItemKind::Error {
                    message: error.clone(),
                },
            }));
            self.emit(AgentEvent::TurnEnded {
                status: TurnStatus::Failed,
                error: Some(error),
            });
        }
    }

    fn emit(&self, event: AgentEvent) {
        // The session's owner stopped listening; the session itself is about to drop.
        self.events.send(event).ok();
    }
}

/// The models Codex offers the signed-in account, from a short-lived app-server.
///
/// # Errors
///
/// When Codex can't start or won't list them.
pub(crate) async fn models(program: &std::path::Path) -> Result<Vec<ProviderModel>, String> {
    let result = ask_once(program, "model/list", json!({}), "list its models").await?;
    Ok(model_list(&result["data"]))
}

/// The skills Codex offers in `cwd`, the project's own among them.
///
/// # Errors
///
/// When Codex can't start or won't list them.
pub(crate) async fn commands(
    program: &std::path::Path,
    cwd: &std::path::Path,
) -> Result<Vec<AgentCommand>, String> {
    let params = json!({ "cwds": [cwd] });
    let result = ask_once(program, "skills/list", params, "list its skills").await?;
    Ok(catalog::codex(&result))
}

/// Who Codex is signed in as: the account's email and plan, `None` when signed out.
///
/// # Errors
///
/// When Codex can't start or won't say.
pub async fn account(program: &std::path::Path) -> Result<Option<CodexAccount>, String> {
    let result = ask_once(program, "account/read", json!({}), "read its account").await?;
    Ok(codex_account(&result["account"]))
}

/// Who Codex is signed in as.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CodexAccount {
    ChatGpt {
        email: Option<String>,
        plan: Option<String>,
    },
    ApiKey,
    Bedrock,
}

fn codex_account(account: &Value) -> Option<CodexAccount> {
    match account["type"].as_str()? {
        "chatgpt" => Some(CodexAccount::ChatGpt {
            email: account["email"].as_str().map(str::to_owned),
            plan: account["planType"].as_str().map(str::to_owned),
        }),
        "apiKey" => Some(CodexAccount::ApiKey),
        "amazonBedrock" => Some(CodexAccount::Bedrock),
        _ => None,
    }
}

/// Sends one request to a short-lived app-server and returns its result.
async fn ask_once(
    program: &std::path::Path,
    method: &str,
    params: Value,
    doing: &str,
) -> Result<Value, String> {
    const REQUEST_ID: u64 = 2;
    let mut command = Command::new(program);
    command.arg("app-server");
    let (_process, pipes) = Process::spawn(command)
        .await
        .map_err(|error| error.to_string())?;
    let input = json_lines(pipes.stdin);
    for message in [
        json!({ "id": 1, "method": "initialize", "params": initialize_params() }),
        json!({ "method": "initialized", "params": {} }),
        json!({ "id": REQUEST_ID, "method": method, "params": params }),
    ] {
        input
            .send(message)
            .map_err(|_| "Codex closed early".to_owned())?;
    }
    let mut lines = BufReader::new(pipes.stdout).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        let Ok(mut message) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if message["id"].as_u64() == Some(REQUEST_ID) && message["method"].is_null() {
            if let Some(error) = message["error"]["message"].as_str() {
                return Err(format!("Codex couldn't {doing}: {error}"));
            }
            return Ok(message["result"].take());
        }
    }
    Err(format!("Codex closed before it could {doing}"))
}

fn model_list(data: &Value) -> Vec<ProviderModel> {
    data.as_array()
        .into_iter()
        .flatten()
        .filter(|model| !model["hidden"].as_bool().unwrap_or(false))
        .filter_map(|model| {
            let id = model["model"].as_str().or_else(|| model["id"].as_str())?;
            let efforts: Vec<Effort> = model["supportedReasoningEfforts"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|option| option["reasoningEffort"].as_str()?.parse().ok())
                .collect();
            let default_effort = model["defaultReasoningEffort"]
                .as_str()
                .and_then(|effort| effort.parse().ok())
                .filter(|effort| efforts.contains(effort))
                .or_else(|| efforts.first().copied());
            Some(ProviderModel {
                id: id.to_owned(),
                name: model["displayName"].as_str().unwrap_or(id).to_owned(),
                description: model["description"].as_str().map(str::to_owned),
                efforts,
                default_effort,
            })
        })
        .collect()
}

fn app_server(params: &SessionParams) -> Command {
    let mut command = Command::new(&params.program);
    command.arg("app-server").current_dir(&params.cwd);
    if let Some(tools) = &params.tools {
        for setting in tool_settings(tools) {
            command.arg("-c").arg(setting);
        }
    }
    command
}

/// The tool server as `-c` overrides; each value is TOML, so strings go in as JSON strings,
/// which TOML reads the same.
fn tool_settings(tools: &ToolServer) -> Vec<String> {
    let key = format!("mcp_servers.{}", tools.name);
    let quoted = |text: &str| Value::String(text.to_string()).to_string();
    let env: Vec<String> = tools
        .env
        .iter()
        .map(|(name, value)| format!("{name} = {}", quoted(value)))
        .collect();
    let mut settings = vec![
        format!("{key}.command={}", quoted(&tools.command.to_string_lossy())),
        format!("{key}.args={}", json!(tools.args)),
        format!("{key}.env={{ {} }}", env.join(", ")),
    ];
    settings.extend(
        tools
            .tools
            .iter()
            .map(|tool| format!("{key}.tools.{tool}.approval_mode=\"approve\"")),
    );
    settings
}

fn initialize_params() -> Value {
    json!({
        "clientInfo": { "name": CLIENT_NAME, "title": CLIENT_TITLE, "version": env!("CARGO_PKG_VERSION") },
        "capabilities": { "experimentalApi": true, "optOutNotificationMethods": ["turn/diff/updated"] },
    })
}

fn steer_params(thread: &str, turn: &str, prompt: &str) -> Value {
    json!({
        "threadId": thread,
        "expectedTurnId": turn,
        "input": [{ "type": "text", "text": prompt, "text_elements": [] }],
    })
}

fn turn_params(
    thread: &str,
    prompt: &str,
    mode: Mode,
    model: Option<&str>,
    effort: Option<Effort>,
) -> Value {
    let (approval, _, sandbox) = permissions(mode);
    let effort = effort.map(Effort::as_str);
    let collaboration = if mode == Mode::Plan {
        "plan"
    } else {
        "default"
    };
    json!({
        "threadId": thread,
        "input": [{ "type": "text", "text": prompt, "text_elements": [] }],
        "model": model,
        "effort": effort,
        "approvalPolicy": approval,
        "approvalsReviewer": if mode == Mode::Auto { "auto_review" } else { "user" },
        "sandboxPolicy": sandbox,
        // Codex reads the effort from here once a collaboration mode is set.
        "collaborationMode": {
            "mode": collaboration,
            "settings": { "model": model, "reasoning_effort": effort },
        },
    })
}

/// Ferro's mode as Codex's approval policy, thread sandbox and turn sandbox policy.
fn permissions(mode: Mode) -> (&'static str, &'static str, Value) {
    match mode {
        Mode::Ask => ("untrusted", "read-only", json!({ "type": "readOnly" })),
        Mode::AcceptEdits | Mode::Auto => (
            "on-request",
            "workspace-write",
            json!({ "type": "workspaceWrite" }),
        ),
        Mode::Plan => ("on-request", "read-only", json!({ "type": "readOnly" })),
        Mode::FullAccess => (
            "never",
            "danger-full-access",
            json!({ "type": "dangerFullAccess" }),
        ),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{CodexAccount, codex_account};

    #[test]
    fn an_account_says_how_codex_is_signed_in() {
        let chatgpt = json!({ "type": "chatgpt", "email": "sam@example.com", "planType": "plus" });
        assert_eq!(
            codex_account(&chatgpt),
            Some(CodexAccount::ChatGpt {
                email: Some("sam@example.com".to_owned()),
                plan: Some("plus".to_owned()),
            })
        );
        assert_eq!(
            codex_account(&json!({ "type": "apiKey" })),
            Some(CodexAccount::ApiKey)
        );
        assert_eq!(
            codex_account(&json!({ "type": "amazonBedrock" })),
            Some(CodexAccount::Bedrock)
        );
        assert_eq!(codex_account(&json!(null)), None);
    }
}
