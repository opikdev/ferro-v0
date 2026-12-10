//! GitHub, through the `gh` CLI the user is already signed in to. Ferro keeps no token.

use std::path::{Path, PathBuf};
use std::process::Stdio;

use ferro_protocol::Issue;
use serde::Deserialize;
use tokio::process::Command;

use crate::ansi::strip_escapes;
use crate::git;

const GITHUB_HOST: &str = "github.com";
/// Lines of a failed CI job's log sent to the agent, from its end.
const LOG_LINES: usize = 150;
/// Open issues listed to start work from, newest first.
const ISSUE_LIMIT: &str = "30";

#[derive(Debug, thiserror::Error)]
pub(crate) enum ForgeError {
    #[error("running gh: {0}")]
    Spawn(#[from] std::io::Error),
    #[error("gh {command}: {message}")]
    Failed { command: String, message: String },
    #[error("couldn't read what gh said: {0}")]
    Unreadable(String),
}

/// A repository on GitHub that `gh` can reach.
#[derive(Debug, Clone)]
pub(crate) struct GitHub {
    gh: PathBuf,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum PrState {
    Open,
    Merged,
    Closed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Outcome {
    Pending,
    Passed,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct CiRun {
    pub(crate) name: String,
    pub(crate) outcome: Outcome,
    pub(crate) url: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct PrStatus {
    pub(crate) state: PrState,
    pub(crate) head: String,
    pub(crate) conflicting: bool,
    pub(crate) checks: Vec<CiRun>,
}

impl GitHub {
    /// The forge for `repo`: GitHub when its `origin` is there and `gh` is signed in.
    pub(crate) async fn detect(repo: &Path, gh: Option<&Path>) -> Option<Self> {
        let origin = git::origin(repo).await?;
        if !origin.contains(GITHUB_HOST) {
            return None;
        }
        let gh = match gh {
            Some(gh) => gh.to_owned(),
            None => tokio::task::spawn_blocking(|| ferro_agents::find("gh"))
                .await
                .ok()??,
        };
        let github = Self { gh };
        github.run(repo, &["auth", "status"]).await.ok()?;
        Some(github)
    }

    /// Opens a pull request from `branch` into `base`; returns its number and URL.
    pub(crate) async fn open_pr(
        &self,
        dir: &Path,
        base: &str,
        branch: &str,
        title: &str,
        body: &str,
    ) -> Result<(u64, String), ForgeError> {
        let printed = self
            .run(
                dir,
                &[
                    "pr", "create", "--base", base, "--head", branch, "--title", title, "--body",
                    body,
                ],
            )
            .await?;
        let url = printed
            .lines()
            .rev()
            .find(|line| line.starts_with("https://"))
            .ok_or_else(|| ForgeError::Unreadable(printed.clone()))?
            .trim()
            .to_owned();
        let number = url
            .rsplit('/')
            .next()
            .and_then(|number| number.parse().ok())
            .ok_or_else(|| ForgeError::Unreadable(url.clone()))?;
        Ok((number, url))
    }

    pub(crate) async fn status(&self, dir: &Path, number: u64) -> Result<PrStatus, ForgeError> {
        let json = self
            .run(
                dir,
                &[
                    "pr",
                    "view",
                    &number.to_string(),
                    "--json",
                    "state,headRefOid,mergeable,statusCheckRollup",
                ],
            )
            .await?;
        parse_status(&json)
    }

    /// Squash-merges the pull request, only if its head is still `head`.
    pub(crate) async fn merge(
        &self,
        dir: &Path,
        number: u64,
        head: &str,
    ) -> Result<(), ForgeError> {
        self.run(
            dir,
            &[
                "pr",
                "merge",
                &number.to_string(),
                "--squash",
                "--match-head-commit",
                head,
            ],
        )
        .await?;
        Ok(())
    }

    pub(crate) async fn issues(&self, dir: &Path) -> Result<Vec<Issue>, ForgeError> {
        let json = self
            .run(
                dir,
                &[
                    "issue",
                    "list",
                    "--state",
                    "open",
                    "--limit",
                    ISSUE_LIMIT,
                    "--json",
                    "number,title,body,url",
                ],
            )
            .await?;
        serde_json::from_str(&json).map_err(|error| ForgeError::Unreadable(error.to_string()))
    }

    /// The end of the log of the failed job behind a check's URL, when it's a GitHub Actions run.
    pub(crate) async fn failure_log(&self, dir: &Path, url: &str) -> Option<String> {
        let run = url
            .split_once("/actions/runs/")?
            .1
            .split('/')
            .next()?
            .to_owned();
        let log = self
            .run(dir, &["run", "view", &run, "--log-failed"])
            .await
            .ok()?;
        let plain = strip_escapes(&log);
        let lines: Vec<&str> = plain.lines().collect();
        Some(lines[lines.len().saturating_sub(LOG_LINES)..].join("\n"))
    }

    async fn run(&self, dir: &Path, args: &[&str]) -> Result<String, ForgeError> {
        let output = Command::new(&self.gh)
            .args(args)
            .current_dir(dir)
            .env("PATH", ferro_agents::user_path())
            .env("GH_PROMPT_DISABLED", "1")
            .env("GH_NO_UPDATE_NOTIFIER", "1")
            .env("NO_COLOR", "1")
            .stdin(Stdio::null())
            .kill_on_drop(true)
            .output()
            .await?;
        if output.status.success() {
            Ok(String::from_utf8_lossy(&output.stdout).into_owned())
        } else {
            Err(ForgeError::Failed {
                command: args.iter().take(2).copied().collect::<Vec<_>>().join(" "),
                message: String::from_utf8_lossy(&output.stderr).trim().to_owned(),
            })
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PrView {
    state: String,
    head_ref_oid: String,
    #[serde(default)]
    mergeable: String,
    #[serde(default)]
    status_check_rollup: Vec<Rollup>,
}

/// A check run (GitHub Actions and apps) or a commit status (older integrations).
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Rollup {
    name: Option<String>,
    context: Option<String>,
    status: Option<String>,
    conclusion: Option<String>,
    state: Option<String>,
    details_url: Option<String>,
    target_url: Option<String>,
}

fn parse_status(json: &str) -> Result<PrStatus, ForgeError> {
    let view: PrView =
        serde_json::from_str(json).map_err(|error| ForgeError::Unreadable(error.to_string()))?;
    let state = match view.state.as_str() {
        "MERGED" => PrState::Merged,
        "CLOSED" => PrState::Closed,
        _ => PrState::Open,
    };
    let checks = view
        .status_check_rollup
        .into_iter()
        .map(|rollup| {
            let outcome = match (
                rollup.status.as_deref(),
                rollup.conclusion.as_deref(),
                rollup.state.as_deref(),
            ) {
                (Some("COMPLETED"), Some("SUCCESS" | "NEUTRAL" | "SKIPPED"), _)
                | (None, _, Some("SUCCESS")) => Outcome::Passed,
                (Some("COMPLETED"), _, _) | (None, _, Some("FAILURE" | "ERROR")) => Outcome::Failed,
                _ => Outcome::Pending,
            };
            CiRun {
                name: rollup.name.or(rollup.context).unwrap_or_default(),
                outcome,
                url: rollup.details_url.or(rollup.target_url),
            }
        })
        .collect();
    Ok(PrStatus {
        state,
        head: view.head_ref_oid,
        conflicting: view.mergeable == "CONFLICTING",
        checks,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_check_runs_and_commit_statuses() {
        let json = r#"{"state":"OPEN","headRefOid":"abc123","mergeable":"MERGEABLE","statusCheckRollup":[
          {"__typename":"CheckRun","name":"build","status":"COMPLETED","conclusion":"SUCCESS","detailsUrl":"https://github.com/o/r/actions/runs/7/job/8"},
          {"__typename":"CheckRun","name":"e2e","status":"COMPLETED","conclusion":"FAILURE","detailsUrl":"https://github.com/o/r/actions/runs/9/job/10"},
          {"__typename":"CheckRun","name":"lint","status":"IN_PROGRESS","conclusion":""},
          {"__typename":"StatusContext","context":"ci/legacy","state":"PENDING","targetUrl":"https://ci.example/1"},
          {"__typename":"StatusContext","context":"deploy","state":"SUCCESS"}
        ]}"#;
        let status = parse_status(json).expect("parses");
        assert_eq!(status.state, PrState::Open);
        assert_eq!(status.head, "abc123");
        assert!(!status.conflicting);
        let outcomes: Vec<(&str, Outcome)> = status
            .checks
            .iter()
            .map(|check| (check.name.as_str(), check.outcome))
            .collect();
        assert_eq!(
            outcomes,
            [
                ("build", Outcome::Passed),
                ("e2e", Outcome::Failed),
                ("lint", Outcome::Pending),
                ("ci/legacy", Outcome::Pending),
                ("deploy", Outcome::Passed),
            ]
        );

        let merged = parse_status(
            r#"{"state":"MERGED","headRefOid":"d","mergeable":"UNKNOWN","statusCheckRollup":[]}"#,
        )
        .expect("parses");
        assert_eq!(merged.state, PrState::Merged);
    }
}
