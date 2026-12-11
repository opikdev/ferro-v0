use std::collections::HashMap;
use std::io;
use std::path::PathBuf;

use ferro_protocol::{Agent, Capabilities, Runtime};
use tokio::sync::OnceCell;

#[derive(Debug, thiserror::Error)]
#[error("{} isn't installed: there's no `{}` on your PATH", .0.name(), ferro_agents::program(*.0))]
pub(crate) struct NotInstalled(pub Runtime);

/// The agent CLIs on this machine. Listing their models starts each CLI, so it's done once.
pub(crate) struct Agents {
    /// Where to find a CLI instead of on the user's `PATH`.
    overrides: HashMap<Runtime, PathBuf>,
    listed: OnceCell<Vec<Agent>>,
}

impl Agents {
    pub(crate) fn new(overrides: HashMap<Runtime, PathBuf>) -> Self {
        Self {
            overrides,
            listed: OnceCell::new(),
        }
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

    pub(crate) async fn list(&self) -> &[Agent] {
        self.listed
            .get_or_init(|| async {
                let listings = Runtime::ALL.map(|runtime| self.describe(runtime));
                let [claude, codex, antigravity] = listings;
                let (claude, codex, antigravity) = tokio::join!(claude, codex, antigravity);
                vec![claude, codex, antigravity]
            })
            .await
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
