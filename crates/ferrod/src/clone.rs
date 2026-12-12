//! Cloning a repository into a new folder, reporting git's progress as it goes.

use std::path::{Path, PathBuf};
use std::process::Stdio;

use tokio::io::AsyncReadExt as _;
use tokio::process::Command;
use tokio_util::sync::CancellationToken;

use crate::git;

/// The highest number tried after a taken folder name, as in `app-2`.
const MAX_SUFFIX: u32 = 99;

#[derive(Debug, thiserror::Error)]
pub(crate) enum CloneError {
    #[error("“{0}” isn't a repository address or owner/name")]
    BadSource(String),
    #[error("every name for {0} is taken in that folder")]
    NoFreeName(String),
    #[error("owner/name clones need GitHub's gh; give the full address instead")]
    NoGh,
    #[error("couldn't clone: {0}")]
    Failed(String),
    #[error("cloning needs git, which comes with Apple's developer tools")]
    NoGit,
    #[error("the clone was cancelled")]
    Cancelled,
    #[error("cloning: {0}")]
    Io(#[from] std::io::Error),
}

/// A step of git's progress: what it's doing and how far through.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Step {
    pub(crate) stage: String,
    pub(crate) percent: Option<u8>,
}

/// What to clone, worked out from what the user typed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Source {
    Url(String),
    /// `owner/name` on GitHub.
    GitHub(String),
}

impl Source {
    pub(crate) fn parse(typed: &str) -> Result<Self, CloneError> {
        let typed = typed.trim();
        let plain = |part: &str| {
            !part.is_empty()
                && part
                    .chars()
                    .all(|char| char.is_alphanumeric() || matches!(char, '-' | '_' | '.'))
        };
        if typed.contains("://") || typed.contains('@') {
            return Ok(Self::Url(typed.to_owned()));
        }
        match typed.split_once('/') {
            Some((owner, name)) if plain(owner) && plain(name) => {
                Ok(Self::GitHub(typed.to_owned()))
            }
            _ => Err(CloneError::BadSource(typed.to_owned())),
        }
    }

    /// The folder name git would give it: the last part, without `.git`.
    pub(crate) fn name(&self) -> String {
        let text = match self {
            Self::Url(url) | Self::GitHub(url) => url,
        };
        let last = text
            .trim_end_matches('/')
            .rsplit(['/', ':'])
            .next()
            .unwrap_or(text);
        last.strip_suffix(".git").unwrap_or(last).to_owned()
    }
}

/// A folder in `parent` for `name` that doesn't exist yet: `name`, else `name-2`, `name-3`…
pub(crate) async fn free_folder(parent: &Path, name: &str) -> Result<PathBuf, CloneError> {
    let first = parent.join(name);
    if !exists(&first).await {
        return Ok(first);
    }
    for suffix in 2..=MAX_SUFFIX {
        let next = parent.join(format!("{name}-{suffix}"));
        if !exists(&next).await {
            return Ok(next);
        }
    }
    Err(CloneError::NoFreeName(name.to_owned()))
}

async fn exists(path: &Path) -> bool {
    tokio::fs::symlink_metadata(path).await.is_ok()
}

/// Clones `source` into `into`, which must not exist yet. On failure or cancel the folder is
/// deleted, since only this clone made it.
pub(crate) async fn clone(
    source: &Source,
    into: &Path,
    gh: Option<&Path>,
    cancel: &CancellationToken,
    mut progress: impl FnMut(Step),
) -> Result<(), CloneError> {
    if !git::installed() {
        return Err(CloneError::NoGit);
    }
    let mut command = match source {
        Source::Url(url) => {
            let mut git = Command::new("git");
            git.args(["clone", "--progress", url]).arg(into);
            git
        }
        Source::GitHub(slug) => {
            let mut gh = Command::new(gh.ok_or(CloneError::NoGh)?);
            gh.args(["repo", "clone", slug])
                .arg(into)
                .args(["--", "--progress"]);
            gh
        }
    };
    command
        .env("PATH", ferro_agents::user_path())
        // A clone that would ask for a password hangs with no one to answer; fail instead.
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let mut child = command.spawn()?;
    let mut stderr = child.stderr.take().expect("stderr is piped");

    let mut said = String::new();
    let mut last_words: Vec<String> = Vec::new();
    let mut buffer = [0_u8; 4096];
    let outcome = loop {
        tokio::select! {
            () = cancel.cancelled() => break Err(CloneError::Cancelled),
            read = stderr.read(&mut buffer) => match read {
                Ok(0) => break Ok(()),
                Ok(count) => {
                    said.push_str(&String::from_utf8_lossy(&buffer[..count]));
                    // git rewrites its progress line with carriage returns.
                    while let Some(end) = said.find(['\r', '\n']) {
                        let line: String = said.drain(..=end).collect();
                        if let Some(step) = step_in(&line) {
                            progress(step);
                        } else if !line.trim().is_empty() {
                            last_words.push(line.trim().to_owned());
                        }
                    }
                }
                Err(error) => break Err(CloneError::Io(error)),
            },
        }
    };
    let outcome = match outcome {
        Ok(()) => {
            let status = child.wait().await?;
            if status.success() {
                Ok(())
            } else {
                Err(CloneError::Failed(reason(&last_words)))
            }
        }
        Err(error) => {
            child.kill().await.ok();
            Err(error)
        }
    };
    if outcome.is_err() && exists(into).await {
        tokio::fs::remove_dir_all(into).await.ok();
    }
    outcome
}

/// git's error line, without its `fatal:` prefix.
fn reason(lines: &[String]) -> String {
    lines
        .iter()
        .rev()
        .find_map(|line| {
            line.strip_prefix("fatal: ")
                .or(line.strip_prefix("error: "))
        })
        .or(lines.last().map(String::as_str))
        .unwrap_or("git stopped without saying why")
        .to_owned()
}

/// `Receiving objects:  42% (420/1000), 1.2 MiB | 3 MiB/s` reads as that stage at 42%.
fn step_in(line: &str) -> Option<Step> {
    let line = line.trim().strip_prefix("remote: ").unwrap_or(line.trim());
    let (stage, rest) = line.split_once(':')?;
    let percent = rest.trim().split_once('%')?.0.trim().parse::<u8>().ok()?;
    Some(Step {
        stage: stage.trim().to_owned(),
        percent: Some(percent),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_the_user_types_is_read_as_an_address_or_owner_and_name() {
        assert_eq!(
            Source::parse(" acme/web ").ok(),
            Some(Source::GitHub("acme/web".to_owned()))
        );
        assert_eq!(
            Source::parse("git@github.com:acme/web.git")
                .ok()
                .map(|source| source.name()),
            Some("web".to_owned())
        );
        assert_eq!(
            Source::parse("https://example.com/acme/web/")
                .ok()
                .map(|source| source.name()),
            Some("web".to_owned())
        );
        assert!(Source::parse("just words").is_err());
    }

    #[test]
    fn git_progress_lines_give_their_stage_and_percent() {
        assert_eq!(
            step_in("Receiving objects:  42% (420/1000), 1.2 MiB | 3 MiB/s\r"),
            Some(Step {
                stage: "Receiving objects".to_owned(),
                percent: Some(42),
            })
        );
        assert_eq!(step_in("Cloning into 'web'...\n"), None);
    }

    #[tokio::test]
    async fn a_taken_folder_name_gets_a_number() {
        let parent = tempfile::tempdir().expect("temp");
        tokio::fs::create_dir(parent.path().join("web"))
            .await
            .expect("taken");

        let free = free_folder(parent.path(), "web")
            .await
            .expect("a free name");

        assert_eq!(free, parent.path().join("web-2"));
    }

    #[tokio::test]
    async fn a_local_repository_clones_with_progress_and_a_failed_one_leaves_nothing() {
        let work = tempfile::tempdir().expect("temp");
        let origin = work.path().join("origin");
        let git = |args: &[&str], dir: &Path| {
            let status = std::process::Command::new("git")
                .args(args)
                .current_dir(dir)
                .status()
                .expect("git runs");
            assert!(status.success(), "git {args:?}");
        };
        git(&["init", "--quiet", "-b", "main", "origin"], work.path());
        git(
            &[
                "-c",
                "user.name=T",
                "-c",
                "user.email=t@t",
                "commit",
                "--quiet",
                "--allow-empty",
                "-m",
                "first",
            ],
            &origin,
        );
        let into = work.path().join("copy");
        let url = format!("file://{}", origin.display());

        clone(
            &Source::Url(url),
            &into,
            None,
            &CancellationToken::new(),
            |_| {},
        )
        .await
        .expect("it clones");
        assert!(into.join(".git").exists());

        let nowhere = work.path().join("nowhere");
        let missing = format!("file://{}", work.path().join("absent").display());
        let failed = clone(
            &Source::Url(missing),
            &nowhere,
            None,
            &CancellationToken::new(),
            |_| {},
        )
        .await;
        assert!(matches!(failed, Err(CloneError::Failed(_))), "{failed:?}");
        assert!(!nowhere.exists());
    }
}
