use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use tokio::process::Command;

const REMOTE_PREFIX: &str = "origin/";

#[derive(Debug, thiserror::Error)]
pub(crate) enum GitError {
    #[error("running git: {0}")]
    Spawn(#[from] std::io::Error),
    #[error("{0}")]
    Failed(String),
}

/// The top folder of the repository holding `path`.
pub(crate) async fn toplevel(path: &Path) -> Result<PathBuf, GitError> {
    let top = git(path, ["rev-parse", "--show-toplevel"])
        .await
        .map_err(|_| GitError::Failed(format!("{} isn't in a git repository", path.display())))?;
    Ok(PathBuf::from(top))
}

/// The branch the remote calls its default, else the one checked out.
pub(crate) async fn default_branch(repo: &Path) -> Result<String, GitError> {
    let remote = git(
        repo,
        [
            "symbolic-ref",
            "--quiet",
            "--short",
            "refs/remotes/origin/HEAD",
        ],
    )
    .await;
    if let Ok(remote) = remote
        && let Some(branch) = remote.strip_prefix(REMOTE_PREFIX)
    {
        return Ok(branch.to_owned());
    }
    git(repo, ["symbolic-ref", "--short", "HEAD"])
        .await
        .map_err(|_| GitError::Failed("the repository has no branch checked out".to_owned()))
}

/// Checks out a new `branch` at `path`, starting from `start`, and returns the commit it starts
/// from.
pub(crate) async fn add_worktree(
    repo: &Path,
    path: &Path,
    branch: &str,
    start: &str,
) -> Result<String, GitError> {
    let base = git(
        repo,
        ["rev-parse", "--verify", &format!("{start}^{{commit}}")],
    )
    .await?;
    git(
        repo,
        [
            OsStr::new("worktree"),
            OsStr::new("add"),
            OsStr::new("-b"),
            OsStr::new(branch),
            path.as_os_str(),
            OsStr::new(&base),
        ],
    )
    .await?;
    Ok(base)
}

/// Runs git in `dir` and returns its trimmed output.
async fn git<I, S>(dir: &Path, args: I) -> Result<String, GitError>
where
    I: IntoIterator<Item = S>,
    S: AsRef<OsStr>,
{
    let output = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(args)
        .kill_on_drop(true)
        .output()
        .await?;
    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned())
    } else {
        Err(GitError::Failed(
            String::from_utf8_lossy(&output.stderr).trim().to_owned(),
        ))
    }
}
