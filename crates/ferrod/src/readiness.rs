//! What this machine has for running threads: each agent CLI's version and sign-in, git's
//! identity, and GitHub's `gh`.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::Output;
use std::time::Duration;

use ferro_agents::CodexAccount;
use ferro_protocol::{Fit, GitHubReadiness, GitReadiness, Provider, ProviderReadiness, SignIn};
use serde::Deserialize;
use tokio::process::Command;
use tokio::sync::Mutex;

use crate::compat::Compat;
use crate::git;

/// Long enough for a CLI that refreshes its login over the network.
const CHECK_TIMEOUT: Duration = Duration::from_secs(10);
/// Who commits are made as when neither the Mac nor its home folder has a name.
const FALLBACK_NAME: &str = "Ferro";
/// How an account pays when it isn't on a plan.
const API_KEY: &str = "API key";

/// Claude's status check can spend a one-time refresh token, so two at once could sign the user
/// out; checks take turns.
static SIGN_IN_CHECKS: Mutex<()> = Mutex::const_new(());

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ClaudeStatus {
    logged_in: bool,
    subscription_type: Option<String>,
    auth_method: Option<String>,
    api_provider: Option<String>,
    email: Option<String>,
}

/// Who an agent CLI is signed in as.
#[derive(Default)]
struct SignedIn {
    plan: Option<String>,
    account: Option<String>,
}

/// Claude's own login, as opposed to an API key or a cloud provider's.
const CLAUDE_LOGIN: &str = "claude.ai";
const FIRST_PARTY: &str = "firstParty";
/// What a CLI says when it needs signing in; Antigravity names no single message.
const SIGN_IN_WORDS: [&str; 5] = ["auth", "sign in", "log in", "login", "credential"];

/// An agent CLI's version and sign-in, or that it isn't installed when `program` is `None`.
pub(crate) async fn provider(
    provider: Provider,
    program: Option<&Path>,
    home: &Path,
    compat: &Compat,
    managed: bool,
) -> ProviderReadiness {
    let Some(program) = program else {
        return ProviderReadiness {
            provider,
            version: None,
            signed_in: SignIn::No,
            plan: None,
            account: None,
            fit: Fit::Works,
            path: None,
            managed: false,
        };
    };
    let version = version(program).await;
    let (signed_in, who) = {
        let _turn = SIGN_IN_CHECKS.lock().await;
        sign_in(provider, program, home).await
    };
    ProviderReadiness {
        provider,
        signed_in,
        plan: who.plan,
        account: who.account,
        fit: compat.fit(provider, version.as_deref()),
        path: Some(program.to_string_lossy().into_owned()),
        managed,
        version,
    }
}

/// The version an agent CLI says it is.
pub(crate) async fn version(program: &Path) -> Option<String> {
    let mut command = Command::new(program);
    command
        .arg("--version")
        .env("PATH", ferro_agents::user_path())
        .stdin(std::process::Stdio::null())
        .kill_on_drop(true);
    let output = tokio::time::timeout(CHECK_TIMEOUT, command.output())
        .await
        .ok()?
        .ok()
        .filter(|output| output.status.success())?;
    version_in(&String::from_utf8_lossy(&output.stdout))
}

async fn sign_in(provider: Provider, program: &Path, home: &Path) -> (SignIn, SignedIn) {
    match provider {
        Provider::Claude => {
            let Some(output) = run(program, ["auth", "status", "--json"], home).await else {
                return (SignIn::Unknown, SignedIn::default());
            };
            match serde_json::from_slice::<ClaudeStatus>(&output.stdout) {
                Ok(status) if status.logged_in => (SignIn::Yes, claude_account(status)),
                Ok(_) => (SignIn::No, SignedIn::default()),
                Err(_) => (SignIn::Unknown, SignedIn::default()),
            }
        }
        Provider::Codex => match run(program, ["login", "status"], home).await {
            // It prints to stderr, and exits non-zero when signed out.
            Some(output) if output.status.success() => (SignIn::Yes, codex_account(program).await),
            Some(output) if said_signed_out(&output) => (SignIn::No, SignedIn::default()),
            _ => (SignIn::Unknown, SignedIn::default()),
        },
        // Antigravity has no status command; listing its models needs a signed-in account.
        Provider::Antigravity => {
            let signed_in = match run(program, ["models"], home).await {
                Some(output) if output.status.success() => SignIn::Yes,
                Some(output) if asked_to_sign_in(&output) => SignIn::No,
                _ => SignIn::Unknown,
            };
            (signed_in, SignedIn::default())
        }
    }
}

/// Whether a failed command's output asks for a sign-in, rather than failing some other way,
/// such as without a network.
fn asked_to_sign_in(output: &Output) -> bool {
    let text = [&output.stdout[..], &output.stderr[..]].concat();
    let text = String::from_utf8_lossy(&text).to_lowercase();
    SIGN_IN_WORDS.iter().any(|words| text.contains(words))
}

fn claude_account(status: ClaudeStatus) -> SignedIn {
    let plan = match (
        status.api_provider.as_deref(),
        status.auth_method.as_deref(),
    ) {
        (Some(provider), _) if provider != FIRST_PARTY => Some(plan(provider)),
        (_, Some(method)) if method != CLAUDE_LOGIN => Some(API_KEY.to_owned()),
        _ => status.subscription_type.as_deref().map(plan),
    };
    SignedIn {
        plan,
        account: status.email,
    }
}

/// Codex says who it's signed in as only through its app-server; a slow or failed answer
/// still leaves it signed in.
async fn codex_account(program: &Path) -> SignedIn {
    let account = tokio::time::timeout(CHECK_TIMEOUT, ferro_agents::codex_account(program)).await;
    match account {
        Ok(Ok(Some(CodexAccount::ChatGpt { email, plan: name }))) => SignedIn {
            plan: name.as_deref().map(plan),
            account: email,
        },
        Ok(Ok(Some(CodexAccount::ApiKey))) => SignedIn {
            plan: Some(API_KEY.to_owned()),
            account: None,
        },
        Ok(Ok(Some(CodexAccount::Bedrock))) => SignedIn {
            plan: Some("Bedrock".to_owned()),
            account: None,
        },
        _ => SignedIn::default(),
    }
}

fn said_signed_out(output: &Output) -> bool {
    let text = [&output.stdout[..], &output.stderr[..]].concat();
    String::from_utf8_lossy(&text)
        .to_lowercase()
        .contains("not logged in")
}

/// `max` reads `Max`.
fn plan(name: &str) -> String {
    let mut chars = name.chars();
    chars.next().map_or_else(String::new, |first| {
        first.to_uppercase().chain(chars).collect()
    })
}

/// The first word that looks like a version number: `2.1.341 (Claude Code)` or
/// `codex-cli 0.171.0`.
fn version_in(text: &str) -> Option<String> {
    text.split_whitespace()
        .find(|word| word.starts_with(|char: char| char.is_ascii_digit()) && word.contains('.'))
        .map(str::to_owned)
}

/// Whether git is there.
pub(crate) async fn git() -> GitReadiness {
    let installed = tokio::task::spawn_blocking(git::installed)
        .await
        .unwrap_or_default();
    GitReadiness { installed }
}

/// The Mac account's full name, else the name of the user's home folder.
pub(crate) async fn mac_name(home: &Path) -> String {
    let full = run(Path::new("id"), ["-F"], home)
        .await
        .filter(|output| output.status.success())
        .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_owned())
        .filter(|name| !name.is_empty());
    full.unwrap_or_else(|| short_name(home))
}

/// The user's short name, as their home folder is named.
pub(crate) fn short_name(home: &Path) -> String {
    home.file_name().map_or_else(
        || FALLBACK_NAME.to_owned(),
        |name| name.to_string_lossy().into_owned(),
    )
}

/// GitHub's private email for the signed-in user: it links commits to the account without
/// showing a real address.
pub(crate) async fn github_email(gh: &Path, home: &Path) -> Option<String> {
    let template = r#""\(.id)+\(.login)@users.noreply.github.com""#;
    let output = run(gh, ["api", "user", "--jq", template], home).await?;
    let email = String::from_utf8_lossy(&output.stdout).trim().to_owned();
    (output.status.success() && email.contains('@')).then_some(email)
}

/// Whether `gh` is there and signed in to github.com, and as whom.
pub(crate) async fn github(gh: Option<&Path>, home: &Path) -> GitHubReadiness {
    let Some(gh) = gh else {
        return GitHubReadiness {
            installed: false,
            signed_in: SignIn::No,
            account: None,
        };
    };
    let (signed_in, account) =
        match run(gh, ["auth", "status", "--hostname", "github.com"], home).await {
            Some(output) if output.status.success() => {
                let text = [&output.stdout[..], &output.stderr[..]].concat();
                (SignIn::Yes, github_login(&String::from_utf8_lossy(&text)))
            }
            Some(_) => (SignIn::No, None),
            None => (SignIn::Unknown, None),
        };
    GitHubReadiness {
        installed: true,
        signed_in,
        account,
    }
}

/// The name in `gh auth status`'s `Logged in to github.com account sam (keyring)`.
fn github_login(status: &str) -> Option<String> {
    let mut words = status.split_whitespace();
    words.find(|word| *word == "account")?;
    words.next().map(str::to_owned)
}

/// Runs a check with the user's login `PATH` and `home` as `HOME`; `None` if it couldn't start
/// or took too long.
async fn run<I, S>(program: &Path, args: I, home: &Path) -> Option<Output>
where
    I: IntoIterator<Item = S>,
    S: AsRef<OsStr>,
{
    let mut command = Command::new(program);
    command
        .args(args)
        .env("PATH", ferro_agents::user_path())
        .env("HOME", home)
        .stdin(std::process::Stdio::null())
        .kill_on_drop(true);
    tokio::time::timeout(CHECK_TIMEOUT, command.output())
        .await
        .ok()?
        .ok()
}

/// Where `gh` is, if the user has it.
pub(crate) fn find_gh(configured: Option<&Path>) -> Option<PathBuf> {
    configured
        .map(Path::to_path_buf)
        .or_else(|| ferro_agents::find("gh"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn failed(stderr: &str) -> Output {
        use std::os::unix::process::ExitStatusExt as _;
        Output {
            status: std::process::ExitStatus::from_raw(1 << 8),
            stdout: Vec::new(),
            stderr: stderr.as_bytes().to_vec(),
        }
    }

    #[test]
    fn a_failure_counts_as_signed_out_only_when_it_asks_for_a_sign_in() {
        assert!(asked_to_sign_in(&failed(
            "Authentication required. Run `agy`."
        )));
        assert!(asked_to_sign_in(&failed("Please log in with Google first")));
        assert!(!asked_to_sign_in(&failed("dial tcp: no such host")));
    }

    #[test]
    fn versions_are_read_from_each_clis_own_wording() {
        assert_eq!(
            version_in("2.1.341 (Claude Code)\n"),
            Some("2.1.341".to_owned())
        );
        assert_eq!(version_in("codex-cli 0.171.0"), Some("0.171.0".to_owned()));
        assert_eq!(version_in("unknown"), None);
    }

    #[test]
    fn a_plan_name_is_capitalised() {
        assert_eq!(plan("max"), "Max");
    }

    fn claude(method: &str, provider: &str, subscription: Option<&str>) -> SignedIn {
        claude_account(ClaudeStatus {
            logged_in: true,
            subscription_type: subscription.map(str::to_owned),
            auth_method: Some(method.to_owned()),
            api_provider: Some(provider.to_owned()),
            email: Some("sam@example.com".to_owned()),
        })
    }

    #[test]
    fn claude_says_its_plan_or_how_it_pays() {
        let subscribed = claude("claude.ai", "firstParty", Some("max"));
        assert_eq!(subscribed.plan.as_deref(), Some("Max"));
        assert_eq!(subscribed.account.as_deref(), Some("sam@example.com"));
        assert_eq!(
            claude("console", "firstParty", None).plan.as_deref(),
            Some("API key")
        );
        assert_eq!(
            claude("console", "bedrock", None).plan.as_deref(),
            Some("Bedrock")
        );
    }

    #[test]
    fn the_github_login_is_read_from_gh_status() {
        let status = "github.com\n  ✓ Logged in to github.com account sam-doe (keyring)\n";
        assert_eq!(github_login(status).as_deref(), Some("sam-doe"));
        assert_eq!(github_login("You are not logged in"), None);
    }
}
