use std::collections::HashMap;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use ferro_protocol::{Agent, AgentCommand, Capabilities, Runtime};
use tokio::sync::Mutex;

#[derive(Debug, thiserror::Error)]
#[error("{} isn't installed: there's no `{}` on your PATH", .0.name(), ferro_agents::program(*.0))]
pub(crate) struct NotInstalled(pub Runtime);

/// How long a folder's commands are kept: long enough that `/` opens at once while writing a
/// message, short enough that a skill just added turns up.
const COMMANDS_KEPT: Duration = Duration::from_secs(120);

/// The agent CLIs on this machine. Listing their models starts each CLI, so it's done once.
pub(crate) struct Agents {
    /// Where to find a CLI instead of on the user's `PATH`.
    overrides: HashMap<Runtime, PathBuf>,
    /// Listed once, and again when the user fixes one.
    listed: Mutex<Option<Vec<Agent>>>,
    /// Each runtime's commands in a folder, and when they were listed. Held while listing, so
    /// two asks at once start the CLI once.
    commands: Mutex<HashMap<(Runtime, PathBuf), Listed>>,
}

/// Commands as listed at a moment.
struct Listed {
    at: Instant,
    commands: Vec<AgentCommand>,
}

impl Agents {
    pub(crate) fn new(overrides: HashMap<Runtime, PathBuf>) -> Self {
        Self {
            overrides,
            listed: Mutex::default(),
            commands: Mutex::default(),
        }
    }

    /// The commands `runtime` offers in `cwd`, listed again once they're a while old.
    pub(crate) async fn commands(
        &self,
        runtime: Runtime,
        program: &Path,
        cwd: &Path,
    ) -> Result<Vec<AgentCommand>, String> {
        let mut kept = self.commands.lock().await;
        let key = (runtime, cwd.to_path_buf());
        if let Some(listed) = kept.get(&key)
            && listed.at.elapsed() < COMMANDS_KEPT
        {
            return Ok(listed.commands.clone());
        }
        let commands = ferro_agents::commands(runtime, program, cwd).await?;
        let listed = Listed {
            at: Instant::now(),
            commands: commands.clone(),
        };
        kept.insert(key, listed);
        Ok(commands)
    }

    pub(crate) async fn program(
        &self,
        runtime: Runtime,
    ) -> io::Result<Result<PathBuf, NotInstalled>> {
        if let Some(program) = self.overrides.get(&runtime) {
            return Ok(Ok(program.clone()));
        }
        let found =
            tokio::task::spawn_blocking(move || ferro_agents::find(ferro_agents::program(runtime)))
                .await
                .map_err(io::Error::other)?;
        Ok(found.ok_or(NotInstalled(runtime)))
    }

    pub(crate) async fn list(&self) -> Vec<Agent> {
        let mut listed = self.listed.lock().await;
        if let Some(agents) = listed.as_ref() {
            return agents.clone();
        }
        let agents = self.describe_all().await;
        *listed = Some(agents.clone());
        agents
    }

    /// Lists every agent again, as after one is installed or signed in.
    pub(crate) async fn relist(&self) -> Vec<Agent> {
        let mut listed = self.listed.lock().await;
        let agents = self.describe_all().await;
        *listed = Some(agents.clone());
        agents
    }

    async fn describe_all(&self) -> Vec<Agent> {
        let [claude, codex, antigravity] = Runtime::ALL.map(|runtime| self.describe(runtime));
        let (claude, codex, antigravity) = tokio::join!(claude, codex, antigravity);
        vec![claude, codex, antigravity]
    }

    async fn describe(&self, runtime: Runtime) -> Agent {
        let found = match self.program(runtime).await {
            Ok(found) => found.map_err(|missing| missing.to_string()),
            Err(error) => Err(error.to_string()),
        };
        let listed = match found {
            Ok(program) => ferro_agents::models(runtime, &program).await,
            Err(problem) => Err(problem),
        };
        match listed {
            Ok(models) => Agent {
                runtime,
                problem: None,
                models,
                capabilities: capabilities(runtime),
            },
            Err(problem) => {
                tracing::warn!(runtime = runtime.as_str(), %problem, "couldn't list an agent's models");
                Agent {
                    runtime,
                    problem: Some(problem),
                    models: Vec::new(),
                    capabilities: capabilities(runtime),
                }
            }
        }
    }
}

fn capabilities(runtime: Runtime) -> Capabilities {
    Capabilities {
        steer: ferro_agents::steers(runtime),
    }
}
