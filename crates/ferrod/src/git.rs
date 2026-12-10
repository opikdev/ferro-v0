use std::ffi::OsStr;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use tokio::process::Command;

const REMOTE_PREFIX: &str = "origin/";
const SCRATCH_INDEX_PREFIX: &str = "ferro-snapshot-index-";
const SNAPSHOT_MESSAGE: &str = "Ferro snapshot";
/// Snapshots are made the same way on every machine, whatever the user's git identity.
const SNAPSHOT_AUTHOR: [(&str, &str); 4] = [
    ("GIT_AUTHOR_NAME", "Ferro"),
    ("GIT_AUTHOR_EMAIL", "ferro@localhost"),
    ("GIT_COMMITTER_NAME", "Ferro"),
    ("GIT_COMMITTER_EMAIL", "ferro@localhost"),
];
const NO_ENV: [(&str, &str); 0] = [];

static NEXT_SCRATCH: AtomicU64 = AtomicU64::new(0);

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

/// Records the worktree as it is now, untracked files included, as a commit on no branch. With
/// `keep_as`, a ref of that name keeps it from git's cleanup.
pub(crate) async fn snapshot(worktree: &Path, keep_as: Option<&str>) -> Result<String, GitError> {
    let index = git(
        worktree,
        ["rev-parse", "--path-format=absolute", "--git-path", "index"],
    )
    .await?;
    let index = PathBuf::from(index);
    let scratch = index.with_file_name(format!(
        "{SCRATCH_INDEX_PREFIX}{}-{}",
        std::process::id(),
        NEXT_SCRATCH.fetch_add(1, Ordering::Relaxed)
    ));
    // Starting from the real index lets git skip every file whose stat info hasn't changed.
    match tokio::fs::copy(&index, &scratch).await {
        Err(error) if error.kind() != ErrorKind::NotFound => return Err(error.into()),
        _ => {}
    }
    let index_env = [("GIT_INDEX_FILE", scratch.as_os_str())];
    let commit = async {
        run(worktree, ["add", "--all"], index_env).await?;
        let tree = run(worktree, ["write-tree"], index_env).await?;
        run(
            worktree,
            [
                "commit-tree",
                "--no-gpg-sign",
                &tree,
                "-p",
                "HEAD",
                "-m",
                SNAPSHOT_MESSAGE,
            ],
            SNAPSHOT_AUTHOR,
        )
        .await
    }
    .await;
    tokio::fs::remove_file(&scratch).await.ok();
    let commit = commit?;
    if let Some(name) = keep_as {
        git(worktree, ["update-ref", name, &commit]).await?;
    }
    Ok(commit)
}

/// The unified diff from one commit to another, renames found.
pub(crate) async fn diff(dir: &Path, from: &str, to: &str) -> Result<String, GitError> {
    let output = output(
        dir,
        [
            "-c",
            "core.quotePath=false",
            "diff",
            "--no-color",
            "--no-ext-diff",
            "--find-renames",
            "--unified=3",
            from,
            to,
        ],
        NO_ENV,
    )
    .await?;
    Ok(String::from_utf8_lossy(&output).into_owned())
}

/// Every file git would show in `dir`: tracked, or untracked and not ignored. Paths are relative to
/// `dir`.
pub(crate) async fn files(dir: &Path) -> Result<Vec<String>, GitError> {
    let output = output(
        dir,
        [
            "ls-files",
            "--cached",
            "--others",
            "--exclude-standard",
            "--deduplicate",
            "-z",
        ],
        NO_ENV,
    )
    .await?;
    Ok(String::from_utf8_lossy(&output)
        .split('\0')
        .filter(|path| !path.is_empty())
        .map(str::to_owned)
        .collect())
}

/// `git status --porcelain=v1 -z`, untracked files listed one by one.
pub(crate) async fn status(dir: &Path) -> Result<String, GitError> {
    let output = output(
        dir,
        ["status", "--porcelain=v1", "-z", "--untracked-files=all"],
        NO_ENV,
    )
    .await?;
    Ok(String::from_utf8_lossy(&output).into_owned())
}

/// Runs git in `dir` and returns its trimmed output.
async fn git<I, S>(dir: &Path, args: I) -> Result<String, GitError>
where
    I: IntoIterator<Item = S>,
    S: AsRef<OsStr>,
{
    run(dir, args, NO_ENV).await
}

async fn run<I, S, E, K, V>(dir: &Path, args: I, env: E) -> Result<String, GitError>
where
    I: IntoIterator<Item = S>,
    S: AsRef<OsStr>,
    E: IntoIterator<Item = (K, V)>,
    K: AsRef<OsStr>,
    V: AsRef<OsStr>,
{
    let output = output(dir, args, env).await?;
    Ok(String::from_utf8_lossy(&output).trim().to_owned())
}

async fn output<I, S, E, K, V>(dir: &Path, args: I, env: E) -> Result<Vec<u8>, GitError>
where
    I: IntoIterator<Item = S>,
    S: AsRef<OsStr>,
    E: IntoIterator<Item = (K, V)>,
    K: AsRef<OsStr>,
    V: AsRef<OsStr>,
{
    let output = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(args)
        .envs(env)
        .kill_on_drop(true)
        .output()
        .await?;
    if output.status.success() {
        Ok(output.stdout)
    } else {
        Err(GitError::Failed(
            String::from_utf8_lossy(&output.stderr).trim().to_owned(),
        ))
    }
}
