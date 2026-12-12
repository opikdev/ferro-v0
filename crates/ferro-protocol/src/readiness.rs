use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{ProjectId, Provider, TerminalSize};

/// Asks what's in the way of running threads.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CheckSetup {
    /// The project the user is about to start in, whose GitHub use is checked.
    #[serde(default)]
    pub project: Option<ProjectId>,
}

/// What this machine has for running threads, as found just now.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Readiness {
    pub providers: Vec<ProviderReadiness>,
    pub git: GitReadiness,
    /// For a project on GitHub, where `gh` lets threads open pull requests, or when no project
    /// was named, as on first run.
    pub github: Option<GitHubReadiness>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ProviderReadiness {
    pub provider: Provider,
    /// `None` when its CLI isn't installed.
    pub version: Option<String>,
    pub signed_in: SignIn,
    /// The account's plan, such as `Max`, or how it pays, such as `API key`, when the CLI says.
    pub plan: Option<String>,
    /// The signed-in account's email, when the CLI says.
    pub account: Option<String>,
    /// Whether this version works with this Ferro; `Works` when it can't be told.
    pub fit: Fit,
    /// The copy Ferro runs, which may not be the first on `PATH` when that one doesn't work.
    pub path: Option<String>,
}

/// How a CLI's version stands against Ferro's list of versions that work.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Fit {
    Works,
    TooOld {
        minimum: String,
    },
    /// A version known not to work with Ferro.
    Broken,
}

/// Whether a CLI is signed in. A check that fails or takes too long is `Unknown`, never `No`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum SignIn {
    Yes,
    No,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct GitReadiness {
    pub installed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct GitHubReadiness {
    pub installed: bool,
    pub signed_in: SignIn,
    /// The signed-in user's GitHub name.
    pub account: Option<String>,
}

/// Who commits are made as.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct GitIdentity {
    pub name: String,
    pub email: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SetCommitter {
    pub project: ProjectId,
    pub name: String,
    pub email: String,
}

/// A step of first-run setup ferrod can run in a terminal. Only these run, so a client can
/// never hand the daemon a command of its own.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum SetupStep {
    InstallClaude,
    SignInClaude,
    InstallCodex,
    SignInCodex,
    InstallGitHub,
    SignInGitHub,
    InstallGit,
    UpdateClaude,
    UpdateCodex,
    UpdateAntigravity,
    InstallAntigravity,
    SignInAntigravity,
}

/// What a step does to an agent CLI.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CliStep {
    /// Runs the CLI's official installer, into the user's `~/.local/bin`.
    Install,
    SignIn,
    Update,
}

impl SetupStep {
    /// The agent CLI a step works on, and what it does. ferrod runs these on the copy it uses,
    /// which may not be the first on `PATH`, or on its own.
    #[must_use]
    pub fn cli(self) -> Option<(Provider, CliStep)> {
        match self {
            Self::InstallClaude => Some((Provider::Claude, CliStep::Install)),
            Self::SignInClaude => Some((Provider::Claude, CliStep::SignIn)),
            Self::UpdateClaude => Some((Provider::Claude, CliStep::Update)),
            Self::InstallCodex => Some((Provider::Codex, CliStep::Install)),
            Self::SignInCodex => Some((Provider::Codex, CliStep::SignIn)),
            Self::UpdateCodex => Some((Provider::Codex, CliStep::Update)),
            Self::InstallAntigravity => Some((Provider::Antigravity, CliStep::Install)),
            Self::UpdateAntigravity => Some((Provider::Antigravity, CliStep::Update)),
            Self::SignInAntigravity => Some((Provider::Antigravity, CliStep::SignIn)),
            Self::InstallGitHub | Self::SignInGitHub | Self::InstallGit => None,
        }
    }

    /// What it runs, through the user's login shell; for an agent CLI, what it runs in spirit,
    /// as ferrod names the copy and itself by their full paths.
    #[must_use]
    pub fn command(self) -> &'static str {
        match self {
            Self::InstallClaude => "curl -fsSL https://claude.ai/install.sh | bash",
            Self::SignInClaude => "claude auth login",
            Self::InstallCodex => "curl -fsSL https://chatgpt.com/codex/install.sh | sh",
            Self::SignInCodex => "codex login",
            Self::InstallGitHub => "brew install gh",
            Self::SignInGitHub => "gh auth login --web --git-protocol https",
            Self::InstallGit => "xcode-select --install",
            Self::UpdateClaude => "claude update",
            Self::UpdateCodex => "codex update",
            Self::UpdateAntigravity => "agy update",
            Self::InstallAntigravity => {
                "curl -fsSL https://antigravity.google/cli/install.sh | bash"
            }
            Self::SignInAntigravity => "agy acp --login",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RunSetup {
    pub step: SetupStep,
    pub size: TerminalSize,
}
