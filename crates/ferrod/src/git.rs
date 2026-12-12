use std::ffi::OsStr;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

use ferro_protocol::{Branch, GitIdentity, Millis};
use tokio::io::AsyncWriteExt as _;
use tokio::process::Command;

const REMOTE_PREFIX: &str = "origin/";
/// The remote's pointer to its default branch, which isn't a branch to start from.
const REMOTE_HEAD: &str = "origin/HEAD";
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
/// Once git is found it stays; until then each ask looks again, as it may have just arrived.
static INSTALLED: AtomicBool = AtomicBool::new(false);
/// Apple's stand-in for git until the developer tools are installed.
const APPLE_STUB: &str = "/usr/bin/git";
const XCODE_SELECT: &str = "/usr/bin/xcode-select";

#[derive(Debug, thiserror::Error)]
pub(crate) enum GitError {
    #[error("running git: {0}")]
    Spawn(#[from] std::io::Error),
    #[error("{0}")]
    Failed(String),
    #[error("git isn't installed yet; it comes with Apple's developer tools")]
    Missing,
}

/// Whether git can run. Apple's `/usr/bin/git` is a stub until the developer tools are
/// installed, and running it opens macOS's install prompt, so it's never run to find out.
pub(crate) fn installed() -> bool {
    if INSTALLED.load(Ordering::Relaxed) {
        return true;
    }
    let found = can_run(ferro_agents::find("git").as_deref(), developer_tools);
    if found {
        INSTALLED.store(true, Ordering::Relaxed);
    }
    found
}

/// Whether the `git` found runs git, asking about the developer tools only for Apple's stub.
fn can_run(found: Option<&Path>, developer_tools: impl FnOnce() -> bool) -> bool {
    match found {
        None => false,
        Some(git) if git == Path::new(APPLE_STUB) => developer_tools(),
        Some(_) => true,
    }
}

/// Whether a developer directory is chosen; asking doesn't prompt.
fn developer_tools() -> bool {
    std::process::Command::new(XCODE_SELECT)
        .arg("-p")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|status| status.success())
}

/// A `git` to run, once git is here.
fn command() -> Result<Command, GitError> {
    if installed() {
        Ok(Command::new("git"))
    } else {
        Err(GitError::Missing)
    }
}

/// The top folder of the repository holding `path`.
pub(crate) async fn toplevel(path: &Path) -> Result<PathBuf, GitError> {
    let top = git(path, ["rev-parse", "--show-toplevel"])
        .await
        .map_err(|_| GitError::Failed(format!("{} isn't in a git repository", path.display())))?;
    Ok(PathBuf::from(top))
}

/// The repository `path` belongs to, a worktree's main checkout in place of the worktree.
pub(crate) async fn main_root(path: &Path) -> Option<PathBuf> {
    let found = git(
        path,
        [
            "rev-parse",
            "--path-format=absolute",
            "--show-toplevel",
            "--git-common-dir",
        ],
    )
    .await
    .ok()?;
    let mut lines = found.lines();
    let top = PathBuf::from(lines.next()?);
    let common = Path::new(lines.next()?);
    match common.file_name() {
        Some(name) if name == ".git" => common.parent().map(Path::to_path_buf),
        _ => Some(top),
    }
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

/// Local branches, newest first, then the remote's that no local branch shares a name with.
/// Each is counted against `default`, where git is new enough to (2.41).
pub(crate) async fn branches(repo: &Path, default: &str) -> Result<Vec<Branch>, GitError> {
    let counted = format!("{BRANCH_FORMAT}%00%(ahead-behind:{default})");
    let refs = match list_refs(repo, &counted).await {
        Ok(refs) => refs,
        Err(_) => list_refs(repo, BRANCH_FORMAT).await?,
    };
    let mut local = Vec::new();
    let mut remote = Vec::new();
    for line in refs.lines() {
        let mut fields = line.split('\0');
        let (Some(head), Some(refname), Some(date), Some(track)) =
            (fields.next(), fields.next(), fields.next(), fields.next())
        else {
            continue;
        };
        let (ahead, behind) = fields.next().map_or((None, None), ahead_behind);
        let committed_at = Millis(date.parse::<i64>().unwrap_or(0).saturating_mul(1000));
        let branch = |name: &str, remote: bool| Branch {
            name: name.to_owned(),
            remote,
            current: head == "*",
            committed_at,
            ahead,
            behind,
            behind_remote: behind_remote(track),
            thread: None,
        };
        if let Some(name) = refname.strip_prefix("refs/heads/") {
            local.push(branch(name, false));
        } else if let Some(name) = refname.strip_prefix("refs/remotes/")
            && name != REMOTE_HEAD
        {
            remote.push(branch(name, true));
        }
    }
    remote.retain(|branch| {
        branch
            .name
            .strip_prefix(REMOTE_PREFIX)
            .is_none_or(|bare| !local.iter().any(|each| each.name == bare))
    });
    local.extend(remote);
    Ok(local)
}

/// `*` for the checkout's branch, the ref, its commit time and how it stands with its upstream.
const BRANCH_FORMAT: &str =
    "%(HEAD)%00%(refname)%00%(committerdate:unix)%00%(upstream:track,nobracket)";

async fn list_refs(repo: &Path, format: &str) -> Result<String, GitError> {
    git(
        repo,
        [
            "for-each-ref",
            "--sort=-committerdate",
            &format!("--format={format}"),
            "refs/heads",
            "refs/remotes/origin",
        ],
    )
    .await
}

/// `3 1` as git's `ahead-behind` prints it.
fn ahead_behind(field: &str) -> (Option<u32>, Option<u32>) {
    let mut counts = field.split(' ').map(|count| count.parse::<u32>().ok());
    (counts.next().flatten(), counts.next().flatten())
}

/// How far behind its upstream `track` says a branch is: `behind 3` or `ahead 1, behind 3`.
fn behind_remote(track: &str) -> Option<u32> {
    track
        .split(", ")
        .find_map(|part| part.strip_prefix("behind "))
        .and_then(|count| count.parse().ok())
}

/// When the project last fetched, from the time git wrote `FETCH_HEAD`.
pub(crate) async fn fetched_at(repo: &Path) -> Option<Millis> {
    let common = git(repo, ["rev-parse", "--git-common-dir"]).await.ok()?;
    let modified = tokio::fs::metadata(repo.join(common).join("FETCH_HEAD"))
        .await
        .ok()?
        .modified()
        .ok()?;
    Some(Millis::from(modified))
}

/// Brings the remote's branches up to date, dropping ones it deleted. Nothing to do without one.
pub(crate) async fn fetch(repo: &Path) -> Result<(), GitError> {
    if origin(repo).await.is_none() {
        return Ok(());
    }
    run(
        repo,
        ["fetch", "--prune", "--quiet", "origin"],
        [("GIT_TERMINAL_PROMPT", "0")],
    )
    .await
    .map(drop)
}

/// Whether `name` can be a new branch: a name git allows, and not one taken yet.
pub(crate) async fn new_branch_ok(repo: &Path, name: &str) -> Result<(), BranchNameError> {
    if git(repo, ["check-ref-format", "--branch", name])
        .await
        .is_err()
    {
        return Err(BranchNameError::Invalid(name.to_owned()));
    }
    let taken = git(
        repo,
        [
            "rev-parse",
            "--verify",
            "--quiet",
            &format!("refs/heads/{name}"),
        ],
    )
    .await
    .is_ok();
    if taken {
        return Err(BranchNameError::Taken(name.to_owned()));
    }
    Ok(())
}

#[derive(Debug, thiserror::Error)]
pub(crate) enum BranchNameError {
    #[error("“{0}” can't be a branch name")]
    Invalid(String),
    #[error(
        "a branch named “{0}” already exists; pick it to start from it, or choose another name"
    )]
    Taken(String),
}

/// Whether `branch` tracks one on a remote, so others may know it by its name.
pub(crate) async fn has_upstream(dir: &Path, branch: &str) -> bool {
    git(
        dir,
        [
            "rev-parse",
            "--abbrev-ref",
            "--symbolic-full-name",
            &format!("{branch}@{{upstream}}"),
        ],
    )
    .await
    .is_ok()
}

/// Renames a local branch; a worktree that has it checked out stays on it.
pub(crate) async fn rename_branch(dir: &Path, from: &str, to: &str) -> Result<(), GitError> {
    git(dir, ["branch", "-m", from, to]).await.map(drop)
}

/// The branch the checkout is on.
pub(crate) async fn current_branch(dir: &Path) -> Result<String, GitError> {
    git(dir, ["symbolic-ref", "--quiet", "--short", "HEAD"])
        .await
        .map_err(|_| GitError::Failed("the checkout isn't on a branch".to_owned()))
}

/// Puts the checkout on `branch`, making a local copy first when only the remote has it.
pub(crate) async fn switch(dir: &Path, branch: &str) -> Result<(), GitError> {
    git(dir, ["switch", "--quiet", local_name(branch)])
        .await
        .map(drop)
}

/// The branch's own name: `feature` for the remote's `origin/feature`.
pub(crate) fn local_name(branch: &str) -> &str {
    branch.strip_prefix(REMOTE_PREFIX).unwrap_or(branch)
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

/// Puts the worktree back to a `snapshot`: HEAD where it was then, and every file, untracked ones
/// included, as the snapshot recorded it. Ignored files stay as they are.
pub(crate) async fn restore(worktree: &Path, snapshot: &str) -> Result<(), GitError> {
    let head = format!("{snapshot}^");
    git(worktree, ["reset", "--hard", "--quiet", &head]).await?;
    git(worktree, ["clean", "-d", "--force", "--quiet"]).await?;
    let removed = git(
        worktree,
        [
            "diff",
            "--name-only",
            "--no-renames",
            "--diff-filter=D",
            "-z",
            &head,
            snapshot,
        ],
    )
    .await?;
    let kept = git(worktree, ["ls-tree", "-r", "--name-only", snapshot]).await?;
    if !kept.is_empty() {
        git(worktree, ["checkout", snapshot, "--", "."]).await?;
    }
    for path in removed.split('\0').filter(|path| !path.is_empty()) {
        match tokio::fs::remove_file(worktree.join(path)).await {
            Err(error) if error.kind() != ErrorKind::NotFound => return Err(error.into()),
            _ => {}
        }
    }
    // Back to the index HEAD has, so files the snapshot held untracked stay untracked.
    git(worktree, ["reset", "--quiet"]).await?;
    Ok(())
}

/// Points ref `name` at `commit`, which keeps it from git's cleanup.
pub(crate) async fn keep_ref(repo: &Path, name: &str, commit: &str) -> Result<(), GitError> {
    git(repo, ["update-ref", name, commit]).await?;
    Ok(())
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

/// Whether a diff shows lines whose only change is whitespace.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Whitespace {
    Shown,
    Ignored,
}

/// The unified diff from one commit to another, renames found.
pub(crate) async fn diff(
    dir: &Path,
    from: &str,
    to: &str,
    whitespace: Whitespace,
) -> Result<String, GitError> {
    let mut args = vec![
        "-c",
        "core.quotePath=false",
        "diff",
        "--no-color",
        "--no-ext-diff",
        "--find-renames",
        "--unified=3",
    ];
    if whitespace == Whitespace::Ignored {
        args.push("--ignore-all-space");
    }
    args.extend([from, to]);
    let output = output(dir, args, NO_ENV).await?;
    Ok(String::from_utf8_lossy(&output).into_owned())
}

/// The diff from `from` to `to` for `paths` alone, renames among them found.
pub(crate) async fn diff_paths(
    dir: &Path,
    from: &str,
    to: &str,
    paths: &[&str],
) -> Result<String, GitError> {
    let mut args = vec![
        "-c",
        "core.quotePath=false",
        "diff",
        "--no-color",
        "--no-ext-diff",
        "--find-renames",
        "--unified=3",
        from,
        to,
        "--",
    ];
    args.extend_from_slice(paths);
    let output = output(dir, args, NO_ENV).await?;
    Ok(String::from_utf8_lossy(&output).into_owned())
}

/// The commits `from..to` adds, newest first: per commit a line of `sha`, subject, author and
/// commit time in seconds split by `\x1f`, then its numstat lines.
pub(crate) async fn log_numstat(dir: &Path, from: &str, to: &str) -> Result<String, GitError> {
    git(
        dir,
        [
            "log",
            "--no-color",
            "--numstat",
            "--format=%x1e%H%x1f%s%x1f%an%x1f%ct",
            &format!("{from}..{to}"),
        ],
    )
    .await
}

/// A file's bytes as commit `rev` has it, or `None` when `rev` has no such file.
pub(crate) async fn file_at(
    dir: &Path,
    rev: &str,
    path: &str,
) -> Result<Option<Vec<u8>>, GitError> {
    let listed = git(dir, ["ls-tree", "--name-only", rev, "--", path]).await?;
    if listed.is_empty() {
        return Ok(None);
    }
    Ok(Some(
        output(dir, ["cat-file", "blob", &format!("{rev}:{path}")], NO_ENV).await?,
    ))
}

/// Writes `paths` as commit `rev` has them into the worktree, then puts their index entries back
/// to HEAD's, so a file that was untracked stays untracked. A path `rev` lacks is deleted.
pub(crate) async fn checkout_paths(dir: &Path, rev: &str, paths: &[&str]) -> Result<(), GitError> {
    for path in paths {
        if file_at(dir, rev, path).await?.is_some() {
            git(dir, ["checkout", rev, "--", path]).await?;
        } else {
            match tokio::fs::remove_file(dir.join(path)).await {
                Err(error) if error.kind() != ErrorKind::NotFound => return Err(error.into()),
                _ => {}
            }
        }
    }
    let mut reset = vec!["reset", "--quiet", "--"];
    reset.extend_from_slice(paths);
    git(dir, reset).await?;
    Ok(())
}

/// Takes `patch` back out of the worktree, leaving the index alone.
pub(crate) async fn apply_reverse(dir: &Path, patch: &str) -> Result<(), GitError> {
    let mut child = command()?
        .arg("-C")
        .arg(dir)
        .args(["apply", "--reverse", "--whitespace=nowarn", "-"])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin.write_all(patch.as_bytes()).await?;
    }
    let output = child.wait_with_output().await?;
    if output.status.success() {
        Ok(())
    } else {
        Err(GitError::Failed(
            String::from_utf8_lossy(&output.stderr).trim().to_owned(),
        ))
    }
}

/// The names of the refs under `prefix`, such as `refs/ferro/undo/<thread>/`.
pub(crate) async fn refs_under(repo: &Path, prefix: &str) -> Result<Vec<String>, GitError> {
    let refs = git(repo, ["for-each-ref", "--format=%(refname)", prefix]).await?;
    Ok(refs.lines().map(str::to_owned).collect())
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

/// Whether the worktree has changes git would commit, untracked files included.
/// Whether one file has changes git hasn't committed, a new file included.
pub(crate) async fn is_dirty_path(dir: &Path, path: &str) -> Result<bool, GitError> {
    Ok(!git(dir, ["status", "--porcelain", "--", path])
        .await?
        .is_empty())
}

pub(crate) async fn is_dirty(dir: &Path) -> Result<bool, GitError> {
    Ok(!git(dir, ["status", "--porcelain"]).await?.is_empty())
}

/// Commits everything in the worktree as the user, and returns the new commit.
pub(crate) async fn commit_all(dir: &Path, message: &str) -> Result<String, GitError> {
    git(dir, ["add", "--all"]).await?;
    git(dir, ["commit", "--quiet", "-m", message]).await?;
    head(dir).await
}

pub(crate) async fn head(dir: &Path) -> Result<String, GitError> {
    git(dir, ["rev-parse", "HEAD"]).await
}

/// The commit `name` points at.
pub(crate) async fn resolve(dir: &Path, name: &str) -> Result<String, GitError> {
    git(
        dir,
        ["rev-parse", "--verify", &format!("{name}^{{commit}}")],
    )
    .await
}

/// The repository's first commit, the same in every clone and wherever its folder moves.
pub(crate) async fn root_commit(repo: &Path) -> Option<String> {
    let roots = git(repo, ["rev-list", "--max-parents=0", "HEAD"])
        .await
        .ok()?;
    roots.lines().last().map(str::to_owned)
}

/// Starts git in `dir` on `main` and commits what's in it as the user whose git config is in
/// `home`, so worktrees have a commit to start from.
pub(crate) async fn init_with_commit(
    dir: &Path,
    home: &Path,
    committer: Option<&GitIdentity>,
) -> Result<(), GitError> {
    git(dir, ["init", "--quiet", "-b", "main"]).await?;
    if let Some(committer) = committer {
        set_committer(dir, committer).await?;
    }
    git(dir, ["add", "--all"]).await?;
    run(
        dir,
        ["commit", "--quiet", "--allow-empty", "-m", "Initial commit"],
        [("HOME", home)],
    )
    .await?;
    Ok(())
}

/// Who commits in `dir` are made as, from any of git's config files; `None` when git lacks
/// the name or the email.
pub(crate) async fn committer(dir: &Path, home: &Path) -> Option<GitIdentity> {
    let get = |key: &'static str| run(dir, ["config", "--get", key], [("HOME", home)]);
    let (name, email) = (get("user.name").await.ok()?, get("user.email").await.ok()?);
    (!name.is_empty() && !email.is_empty()).then_some(GitIdentity { name, email })
}

/// Sets who commits in the repository at `dir` are made as, in its own config only.
pub(crate) async fn set_committer(dir: &Path, committer: &GitIdentity) -> Result<(), GitError> {
    git(dir, ["config", "--local", "user.name", &committer.name]).await?;
    git(dir, ["config", "--local", "user.email", &committer.email]).await?;
    Ok(())
}

/// Reconnects the repository and the given worktrees after the repository's folder moved.
pub(crate) async fn repair_worktrees(repo: &Path, worktrees: &[PathBuf]) -> Result<(), GitError> {
    let mut args = vec![OsStr::new("worktree"), OsStr::new("repair")];
    args.extend(worktrees.iter().map(|path| path.as_os_str()));
    git(repo, args).await?;
    Ok(())
}

/// The repository's `origin` URL, if it has one.
pub(crate) async fn origin(repo: &Path) -> Option<String> {
    git(repo, ["remote", "get-url", "origin"]).await.ok()
}

pub(crate) async fn push(dir: &Path, branch: &str) -> Result<(), GitError> {
    git(dir, ["push", "--quiet", "--set-upstream", "origin", branch]).await?;
    Ok(())
}

pub(crate) async fn delete_remote_branch(dir: &Path, branch: &str) -> Result<(), GitError> {
    git(dir, ["push", "--quiet", "origin", "--delete", branch]).await?;
    Ok(())
}

/// The last few commit subjects, which show the repository's message style.
pub(crate) async fn recent_subjects(dir: &Path, count: usize) -> Result<String, GitError> {
    git(dir, ["log", "--format=%s", &format!("-{count}")]).await
}

/// Files changed between `from` and the worktree, with their line counts.
pub(crate) async fn diff_stat(dir: &Path, from: &str) -> Result<String, GitError> {
    git(dir, ["diff", "--stat", from]).await
}

/// Lands `branch` on `base` in the main checkout as one commit with `message`, as a squash merge
/// would. Refuses when `base` has moved on since the branch left it, which needs a rebase first.
pub(crate) async fn squash_merge(
    repo: &Path,
    base: &str,
    branch: &str,
    message: &str,
) -> Result<String, GitError> {
    let base_tip = resolve(repo, base).await?;
    let branch_tip = resolve(repo, branch).await?;
    if !is_ancestor(repo, &base_tip, &branch_tip).await? {
        return Err(GitError::Failed(format!(
            "{base} has moved on since {branch} left it; rebase {branch} first"
        )));
    }
    let tree = format!("{branch_tip}^{{tree}}");
    let commit = git(repo, ["commit-tree", &tree, "-p", &base_tip, "-m", message]).await?;
    let checked_out = git(repo, ["symbolic-ref", "--quiet", "--short", "HEAD"])
        .await
        .is_ok_and(|current| current == base);
    if checked_out {
        // Moves the user's checkout along too; refuses rather than overwrite their edits.
        git(repo, ["merge", "--quiet", "--ff-only", &commit]).await?;
    } else {
        let reference = format!("refs/heads/{base}");
        git(repo, ["update-ref", &reference, &commit, &base_tip]).await?;
    }
    Ok(commit)
}

/// Replays the worktree's commits onto `onto`. On a conflict it puts everything back as it was.
pub(crate) async fn rebase(dir: &Path, onto: &str) -> Result<(), GitError> {
    let rebased = run(dir, ["rebase", "--quiet", onto], [("GIT_EDITOR", "true")]).await;
    if rebased.is_err() {
        git(dir, ["rebase", "--abort"]).await?;
    }
    rebased.map(drop)
}

/// The commit the worktree's change grew from on `branch`, or on its copy on `origin` when that's
/// newer, as after a rebase onto either.
pub(crate) async fn fork_point(dir: &Path, branch: &str) -> Result<String, GitError> {
    let remote = format!("{REMOTE_PREFIX}{branch}");
    let mut args = vec!["merge-base", "HEAD", branch];
    if resolve(dir, &remote).await.is_ok() {
        args.push(&remote);
    }
    git(dir, args).await
}

/// Where a new worktree should start: `branch`, or its copy on `origin` when that has moved on,
/// as when a pull request merged there. Falls back to `branch` when the remote can't be reached.
pub(crate) async fn freshest(repo: &Path, branch: &str) -> String {
    if origin(repo).await.is_none() {
        return branch.to_owned();
    }
    let fetched = run(
        repo,
        ["fetch", "--quiet", "origin", branch],
        [("GIT_TERMINAL_PROMPT", "0")],
    )
    .await;
    let remote = format!("{REMOTE_PREFIX}{branch}");
    match fetched {
        Ok(_) if is_ancestor(repo, branch, &remote).await.unwrap_or(false) => remote,
        _ => branch.to_owned(),
    }
}

/// Whether `commit` is `of` or comes before it; false for a commit this repository lacks.
pub(crate) async fn is_ancestor(dir: &Path, commit: &str, of: &str) -> Result<bool, GitError> {
    Ok(command()?
        .arg("-C")
        .arg(dir)
        .args(["merge-base", "--is-ancestor", commit, of])
        .kill_on_drop(true)
        .status()
        .await?
        .success())
}

/// Removes a thread's worktree and its branch, once its change has landed. Refuses while the
/// worktree holds changes, which would be lost.
pub(crate) async fn remove_worktree(
    repo: &Path,
    worktree: &Path,
    branch: &str,
) -> Result<(), GitError> {
    let path = worktree.to_string_lossy();
    git(repo, ["worktree", "remove", &path]).await?;
    git(repo, ["branch", "--quiet", "-D", branch]).await?;
    Ok(())
}

/// Removes a deleted thread's worktree and branch, unmerged work and all. Either may be gone
/// already, as after a merge, so failures are only logged.
pub(crate) async fn discard_worktree(repo: &Path, worktree: &Path, branch: &str) {
    let path = worktree.to_string_lossy();
    if worktree.exists()
        && let Err(error) = git(repo, ["worktree", "remove", "--force", &path]).await
    {
        tracing::warn!(%error, worktree = %path, "couldn't remove the worktree");
    }
    // A worktree removed by hand leaves an entry git still counts until pruned.
    if let Err(error) = git(repo, ["worktree", "prune"]).await {
        tracing::warn!(%error, "couldn't prune worktrees");
    }
    let exists = git(
        repo,
        [
            "rev-parse",
            "--verify",
            "--quiet",
            &format!("refs/heads/{branch}"),
        ],
    )
    .await
    .is_ok();
    if exists && let Err(error) = git(repo, ["branch", "--quiet", "-D", branch]).await {
        tracing::warn!(%error, branch, "couldn't delete the branch");
    }
}

/// Deletes refs; one that's already gone is skipped.
pub(crate) async fn delete_refs(repo: &Path, refs: &[String]) -> Result<(), GitError> {
    for name in refs {
        let exists = git(repo, ["rev-parse", "--verify", "--quiet", name])
            .await
            .is_ok();
        if exists {
            git(repo, ["update-ref", "-d", name]).await?;
        }
    }
    Ok(())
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
    let output = command()?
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn apples_stub_counts_as_git_only_with_the_developer_tools() {
        let stub = Some(Path::new(APPLE_STUB));
        assert!(!can_run(None, || true));
        assert!(!can_run(stub, || false));
        assert!(can_run(stub, || true));
        let homebrew = Some(Path::new("/opt/homebrew/bin/git"));
        assert!(can_run(homebrew, || panic!("a real git needs no asking")));
    }
}
