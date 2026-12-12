use std::collections::HashMap;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex as SyncMutex};
use std::time::{Duration, Instant};

use ferro_protocol::{AgentCommand, Capabilities, Fit, Provider, ProviderInfo};
use tokio::sync::Mutex;

use crate::clis;
use crate::compat::Compat;
use crate::readiness;

#[derive(Debug, thiserror::Error)]
#[error("{} isn't installed: there's no `{}` on your PATH", .0.name(), ferro_agents::program(*.0))]
pub(crate) struct NotInstalled(pub Provider);

/// How long a folder's commands are kept: long enough that `/` opens at once while writing a
/// message, short enough that a skill just added turns up.
const COMMANDS_KEPT: Duration = Duration::from_secs(120);

/// The agent CLIs on this machine. Listing their models starts each CLI, so it's done once.
pub(crate) struct Providers {
    /// Where to find a CLI instead of on the user's `PATH`.
    overrides: HashMap<Provider, PathBuf>,
    compat: Arc<Compat>,
    /// Where Ferro's own copies are.
    clis: PathBuf,
    /// The copy each provider runs, chosen when first needed and again on each setup check.
    chosen: SyncMutex<HashMap<Provider, PathBuf>>,
    /// Listed once, and again when the user fixes one.
    listed: Mutex<Option<Vec<ProviderInfo>>>,
    /// Each provider's commands in a folder, and when they were listed. Held while listing, so
    /// two asks at once start the CLI once.
    commands: Mutex<HashMap<(Provider, PathBuf), Listed>>,
}

/// Commands as listed at a moment.
struct Listed {
    at: Instant,
    commands: Vec<AgentCommand>,
}

impl Providers {
    pub(crate) fn new(
        overrides: HashMap<Provider, PathBuf>,
        compat: Arc<Compat>,
        clis: PathBuf,
    ) -> Self {
        Self {
            overrides,
            compat,
            clis,
            chosen: SyncMutex::default(),
            listed: Mutex::default(),
            commands: Mutex::default(),
        }
    }

    /// The commands `provider` offers in `cwd`, listed again once they're a while old.
    pub(crate) async fn commands(
        &self,
        provider: Provider,
        program: &Path,
        cwd: &Path,
    ) -> Result<Vec<AgentCommand>, String> {
        let mut kept = self.commands.lock().await;
        let key = (provider, cwd.to_path_buf());
        if let Some(listed) = kept.get(&key)
            && listed.at.elapsed() < COMMANDS_KEPT
        {
            return Ok(listed.commands.clone());
        }
        let commands = ferro_agents::commands(provider, program, cwd).await?;
        let listed = Listed {
            at: Instant::now(),
            commands: commands.clone(),
        };
        kept.insert(key, listed);
        Ok(commands)
    }

    pub(crate) async fn program(
        &self,
        provider: Provider,
    ) -> io::Result<Result<PathBuf, NotInstalled>> {
        let chosen = self
            .chosen
            .lock()
            .expect("lock poisoned")
            .get(&provider)
            .cloned();
        match self.overrides.get(&provider).cloned().or(chosen) {
            Some(program) => Ok(Ok(program)),
            None => self.choose(provider).await,
        }
    }

    /// Picks the copy to run afresh: the first on `PATH` whose version works with Ferro, then
    /// Ferro's own, or the first when none works. With one copy its version isn't asked.
    pub(crate) async fn choose(
        &self,
        provider: Provider,
    ) -> io::Result<Result<PathBuf, NotInstalled>> {
        if let Some(program) = self.overrides.get(&provider) {
            return Ok(Ok(program.clone()));
        }
        let mut copies = tokio::task::spawn_blocking(move || {
            ferro_agents::find_all(ferro_agents::program(provider))
        })
        .await
        .map_err(io::Error::other)?;
        copies.extend(clis::current(&self.clis, provider));
        let mut picked = copies.first().cloned();
        if copies.len() > 1 {
            for copy in &copies {
                let version = readiness::version(copy).await;
                if version.is_some() && self.compat.fit(provider, version.as_deref()) == Fit::Works
                {
                    picked = Some(copy.clone());
                    break;
                }
            }
        }
        let mut chosen = self.chosen.lock().expect("lock poisoned");
        match &picked {
            Some(program) => chosen.insert(provider, program.clone()),
            None => chosen.remove(&provider),
        };
        Ok(picked.ok_or(NotInstalled(provider)))
    }

    pub(crate) fn compat(&self) -> &Compat {
        &self.compat
    }

    /// Ferro's home, whose `clis` folder holds its own copies.
    pub(crate) fn home(&self) -> &Path {
        self.clis.parent().unwrap_or(&self.clis)
    }

    pub(crate) fn is_ours(&self, program: &Path) -> bool {
        clis::is_ours(&self.clis, program)
    }

    pub(crate) async fn list(&self) -> Vec<ProviderInfo> {
        let mut listed = self.listed.lock().await;
        if let Some(agents) = listed.as_ref() {
            return agents.clone();
        }
        let agents = self.describe_all().await;
        *listed = Some(agents.clone());
        agents
    }

    /// Lists every agent again, as after one is installed or signed in.
    pub(crate) async fn relist(&self) -> Vec<ProviderInfo> {
        let mut listed = self.listed.lock().await;
        self.chosen.lock().expect("lock poisoned").clear();
        let agents = self.describe_all().await;
        *listed = Some(agents.clone());
        agents
    }

    async fn describe_all(&self) -> Vec<ProviderInfo> {
        let [claude, codex, antigravity] = Provider::ALL.map(|provider| self.describe(provider));
        let (claude, codex, antigravity) = tokio::join!(claude, codex, antigravity);
        vec![claude, codex, antigravity]
    }

    async fn describe(&self, provider: Provider) -> ProviderInfo {
        let found = match self.program(provider).await {
            Ok(found) => found.map_err(|missing| missing.to_string()),
            Err(error) => Err(error.to_string()),
        };
        let listed = match found {
            Ok(program) => ferro_agents::models(provider, &program).await,
            Err(problem) => Err(problem),
        };
        match listed {
            Ok(models) => ProviderInfo {
                provider,
                problem: None,
                models,
                capabilities: capabilities(provider),
            },
            Err(problem) => {
                tracing::warn!(provider = provider.as_str(), %problem, "couldn't list an agent's models");
                ProviderInfo {
                    provider,
                    problem: Some(problem),
                    models: Vec::new(),
                    capabilities: capabilities(provider),
                }
            }
        }
    }
}

fn capabilities(provider: Provider) -> Capabilities {
    Capabilities {
        steer: ferro_agents::steers(provider),
    }
}
