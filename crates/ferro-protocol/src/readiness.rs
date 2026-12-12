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
}

impl SetupStep {
    /// What it runs, through the user's login shell.
    #[must_use]
    pub fn command(self) -> &'static str {
        match self {
            Self::InstallClaude => "curl -fsSL https://claude.ai/install.sh | bash",
            Self::SignInClaude => "claude auth login",
            Self::InstallCodex => "npm install -g @openai/codex",
            Self::SignInCodex => "codex login",
            Self::InstallGitHub => "brew install gh",
            Self::SignInGitHub => "gh auth login --web --git-protocol https",
            Self::InstallGit => "xcode-select --install",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RunSetup {
    pub step: SetupStep,
    pub size: TerminalSize,
}
