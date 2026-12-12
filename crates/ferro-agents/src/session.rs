use std::io;
use std::path::{Path, PathBuf};

use ferro_protocol::{AgentCommand, AgentRequest, Answer, Effort, Provider, ProviderModel};
use tokio::sync::mpsc;

use crate::{AcpSession, AgentEvent, ClaudeSession, CodexSession, Mode};

#[derive(Debug, Clone)]
pub struct SessionParams {
    /// The agent's CLI.
    pub program: PathBuf,
    /// Where the agent works.
    pub cwd: PathBuf,
    pub mode: Mode,
    /// The agent's default when `None`.
    pub model: Option<String>,
    pub effort: Option<Effort>,
    /// An earlier session to carry on or copy, from an `AgentEvent::Session`.
    pub resume: Option<Resume>,
    /// What the project configures that the user hasn't trusted, so the agent must not load it.
    /// Only Claude Code takes it: Codex loads a project's config only for folders it trusts.
    pub untrusted: Option<Untrusted>,
    /// Folders outside `cwd` the agent may read, such as where attachments are kept. Only
    /// Claude Code needs telling: Codex and Antigravity read outside their folder anyway.
    pub readable: Vec<PathBuf>,
    /// Ferro's own tools for the agent, if it gets any.
    pub tools: Option<ToolServer>,
    /// Added to what the session is told, never in place of it: the instructions of the agent it works as.
    pub instructions: Option<String>,
}

/// What to do with an agent's earlier session.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Resume {
    /// Carry on in it.
    Continue(String),
    /// Carry on in a copy, leaving it as it is. Antigravity can't copy one, so it starts over.
    Fork(String),
}

/// An MCP server the agent starts on stdio, whose tools it may use without asking.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ToolServer {
    pub name: String,
    pub command: PathBuf,
    pub args: Vec<String>,
    pub env: Vec<(String, String)>,
    /// The tools it serves, which the agent uses without asking the user.
    pub tools: Vec<String>,
}

/// A project's own hooks, MCP servers and plugins, held back from the agent.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Untrusted {
    pub mcp_servers: Vec<String>,
    pub plugins: Vec<String>,
}

#[derive(Debug, thiserror::Error)]
pub enum SessionError {
    #[error(transparent)]
    Spawn(#[from] io::Error),
    #[error("the agent has stopped")]
    Stopped,
    #[error("the agent is no longer waiting for this answer")]
    NotWaiting,
    #[error("this agent can't take a message while it works")]
    CantSteer,
}

/// A conversation with one of the agents Ferro runs. Dropping it stops the agent and every
/// command it started.
pub enum Session {
    Claude(ClaudeSession),
    Codex(CodexSession),
    Acp(AcpSession),
}

impl Session {
    /// Starts the agent and reports what it does to `events`, ending with `AgentEvent::Exited`.
    ///
    /// # Errors
    ///
    /// `SessionError::Spawn` when the process can't start.
    pub async fn start(
        provider: Provider,
        params: SessionParams,
        events: mpsc::UnboundedSender<AgentEvent>,
    ) -> Result<Self, SessionError> {
        Ok(match provider {
            Provider::Claude => Self::Claude(ClaudeSession::start(params, events).await?),
            Provider::Codex => Self::Codex(CodexSession::start(params, events).await?),
            Provider::Antigravity => Self::Acp(AcpSession::start(params, events).await?),
        })
    }

    /// Starts a turn.
    ///
    /// # Errors
    ///
    /// `SessionError::Stopped` once the agent has exited.
    pub fn send(&mut self, prompt: &str) -> Result<(), SessionError> {
        match self {
            Self::Claude(session) => session.send(prompt),
            Self::Codex(session) => session.send(prompt),
            Self::Acp(session) => session.send(prompt),
        }
    }

    /// Adds a message to the running turn, which the agent reads at its next step.
    ///
    /// # Errors
    ///
    /// `SessionError::CantSteer` for an agent that takes messages only between turns, and
    /// `SessionError::Stopped` once the agent has exited.
    pub fn steer(&mut self, prompt: &str) -> Result<(), SessionError> {
        match self {
            Self::Claude(session) => session.steer(prompt),
            Self::Codex(session) => session.steer(prompt),
            Self::Acp(_) => Err(SessionError::CantSteer),
        }
    }

    /// Stops the running turn, which then ends as interrupted.
    ///
    /// # Errors
    ///
    /// `SessionError::Stopped` once the agent has exited.
    pub fn interrupt(&mut self) -> Result<(), SessionError> {
        match self {
            Self::Claude(session) => session.interrupt(),
            Self::Codex(session) => session.interrupt(),
            Self::Acp(session) => session.interrupt(),
        }
    }

    /// Answers a request the agent is waiting on.
    ///
    /// # Errors
    ///
    /// `SessionError::NotWaiting` when the agent isn't waiting on `request`, and
    /// `SessionError::Stopped` once it has exited.
    pub fn answer(&mut self, request: &AgentRequest, answer: &Answer) -> Result<(), SessionError> {
        match self {
            Self::Claude(session) => session.answer(request, answer),
            Self::Codex(session) => session.answer(request, answer),
            Self::Acp(session) => session.answer(request, answer),
        }
    }

    /// # Errors
    ///
    /// `SessionError::Stopped` once the agent has exited.
    pub fn set_mode(&mut self, mode: Mode) -> Result<(), SessionError> {
        match self {
            Self::Claude(session) => session.set_mode(mode),
            Self::Codex(session) => session.set_mode(mode),
            Self::Acp(session) => session.set_mode(mode),
        }
    }
}

/// Whether a provider takes a message in the middle of a turn.
#[must_use]
pub const fn steers(provider: Provider) -> bool {
    match provider {
        Provider::Claude | Provider::Codex => true,
        Provider::Antigravity => false,
    }
}

/// The CLI each provider runs, as found on the user's `PATH`.
#[must_use]
pub const fn program(provider: Provider) -> &'static str {
    match provider {
        Provider::Claude => "claude",
        Provider::Codex => "codex",
        Provider::Antigravity => "agy",
    }
}

/// The commands and skills a provider offers in `cwd`, for a message to start with.
///
/// # Errors
///
/// A sentence saying why the CLI couldn't list them.
pub async fn commands(
    provider: Provider,
    program: &Path,
    cwd: &Path,
) -> Result<Vec<AgentCommand>, String> {
    match provider {
        Provider::Claude => crate::claude::commands(program, cwd).await,
        Provider::Codex => crate::codex::commands(program, cwd).await,
        Provider::Antigravity => crate::acp::commands(program, cwd).await,
    }
}

/// The models a provider offers the signed-in account, as its CLI lists them.
///
/// # Errors
///
/// A sentence saying why the CLI couldn't list them.
pub async fn models(provider: Provider, program: &Path) -> Result<Vec<ProviderModel>, String> {
    match provider {
        Provider::Claude => crate::claude::models(program).await,
        Provider::Codex => crate::codex::models(program).await,
        Provider::Antigravity => crate::acp::models(program).await,
    }
}
