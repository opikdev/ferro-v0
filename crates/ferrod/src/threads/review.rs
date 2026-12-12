//! What a thread changed, for review: its diff by scope, the commits on its branch, whole files
//! for the lines a diff leaves out, and putting uncommitted lines back.

use ferro_protocol::{
    BranchCommit, ChangeScope, FileChange, FileSides, GetChanges, GetFileSides, Millis,
    RevertChange, RevertUndo, Thread, ThreadId,
};

use super::{HEAD, ThreadError, Threads};
use crate::changes;
use crate::git::{self, Whitespace};

/// Where the snapshots that let a revert be undone are kept, per thread.
pub(super) const UNDO_REFS: &str = "refs/ferro/undo/";
/// Files bigger than this aren't sent whole; their diff still shows.
const MAX_SIDE_BYTES: usize = 2 * 1024 * 1024;
const RECORD_SEPARATOR: char = '\u{1e}';
const FIELD_SEPARATOR: char = '\u{1f}';
const MILLIS_PER_SECOND: i64 = 1000;

impl Threads {
    /// A thread's diff: one turn's, what isn't committed, the whole branch's, or some commits'.
    pub(crate) async fn changes(
        &self,
        GetChanges {
            thread,
            scope,
            ignore_whitespace,
        }: GetChanges,
    ) -> Result<Vec<FileChange>, ThreadError> {
        let record = self.git_record(thread)?;
        let (from, to) = self.range(&record, &scope).await?;
        let whitespace = if ignore_whitespace {
            Whitespace::Ignored
        } else {
            Whitespace::Shown
        };
        Ok(changes::parse(
            &git::diff(&record.worktree.path, &from, &to, whitespace).await?,
        ))
    }

    /// The commits the thread's branch adds to where it started, newest first.
    pub(crate) async fn commits(&self, thread: ThreadId) -> Result<Vec<BranchCommit>, ThreadError> {
        let record = self.git_record(thread)?;
        let log = git::log_numstat(&record.worktree.path, &record.worktree.base, HEAD).await?;
        Ok(parse_log(&log))
    }

    /// A changed file's text before and after, so a diff can show the lines around its hunks.
    pub(crate) async fn sides(
        &self,
        GetFileSides {
            thread,
            scope,
            path,
            old_path,
        }: GetFileSides,
    ) -> Result<FileSides, ThreadError> {
        let record = self.git_record(thread)?;
        let worktree = &record.worktree.path;
        let (from, to) = self.range(&record, &scope).await?;
        let old = git::file_at(worktree, &from, old_path.as_deref().unwrap_or(&path)).await?;
        let new = git::file_at(worktree, &to, &path).await?;
        Ok(FileSides {
            old: text(&path, old)?,
            new: text(&path, new)?,
        })
    }

    /// Puts a file, or one hunk of it, back as the last commit has it. The worktree as it was
    /// just before is kept under a ref, so the revert can be undone.
    pub(crate) async fn revert(
        &self,
        RevertChange { thread, path, hunk }: RevertChange,
    ) -> Result<RevertUndo, ThreadError> {
        let record = self.git_record(thread)?;
        // The agent may be writing the same file.
        if self.is_busy(thread).await {
            return Err(ThreadError::Busy);
        }
        let worktree = &record.worktree.path;
        let keep_as = format!("{UNDO_REFS}{thread}/{}", Millis::now().0);
        let snapshot = git::snapshot(worktree, Some(&keep_as)).await?;
        let file = changes::parse(&git::diff(worktree, HEAD, &snapshot, Whitespace::Shown).await?)
            .into_iter()
            .find(|file| file.path == path)
            .ok_or_else(|| ThreadError::NothingToRevert(path.clone()))?;
        let paths: Vec<String> = std::iter::once(file.path).chain(file.old_path).collect();
        let refs: Vec<&str> = paths.iter().map(String::as_str).collect();
        match hunk {
            None => git::checkout_paths(worktree, HEAD, &refs).await?,
            Some(index) => {
                let diff = git::diff_paths(worktree, HEAD, &snapshot, &refs).await?;
                let patch = usize::try_from(index)
                    .ok()
                    .and_then(|index| changes::hunk_patch(&diff, index))
                    .ok_or_else(|| ThreadError::NothingToRevert(path.clone()))?;
                git::apply_reverse(worktree, &patch).await?;
            }
        }
        Ok(RevertUndo {
            thread,
            snapshot,
            paths,
        })
    }

    /// Puts back the files a revert changed, as they were just before it.
    pub(crate) async fn undo_revert(
        &self,
        RevertUndo {
            thread,
            snapshot,
            paths,
        }: RevertUndo,
    ) -> Result<(), ThreadError> {
        let record = self.git_record(thread)?;
        if self.is_busy(thread).await {
            return Err(ThreadError::Busy);
        }
        if !is_sha(&snapshot) {
            return Err(ThreadError::NoCommit(snapshot));
        }
        let refs: Vec<&str> = paths.iter().map(String::as_str).collect();
        git::checkout_paths(&record.worktree.path, &snapshot, &refs).await?;
        Ok(())
    }

    /// The thread, when its project is in git: a plain folder has no diff to show.
    fn git_record(&self, thread: ThreadId) -> Result<Thread, ThreadError> {
        let record = self
            .store
            .thread(thread)?
            .ok_or(ThreadError::NoThread(thread))?;
        if !self.in_git(&record)? {
            return Err(ThreadError::PlainFolder);
        }
        Ok(record)
    }

    /// The two commits a scope's diff runs between; the worktree as it is now is snapshotted.
    async fn range(
        &self,
        record: &Thread,
        scope: &ChangeScope,
    ) -> Result<(String, String), ThreadError> {
        let worktree = &record.worktree.path;
        Ok(match scope {
            ChangeScope::Turn { turn } => {
                let (start, end) = self
                    .store
                    .turn_snapshots(record.id, *turn)?
                    .ok_or(ThreadError::NoSnapshot)?;
                let end = match end {
                    Some(end) => end,
                    None => git::snapshot(worktree, None).await?,
                };
                (start, end)
            }
            ChangeScope::Uncommitted => (HEAD.to_owned(), git::snapshot(worktree, None).await?),
            ChangeScope::Branch => (
                record.worktree.base.clone(),
                git::snapshot(worktree, None).await?,
            ),
            ChangeScope::Commits { first, last } => {
                let base = &record.worktree.base;
                let first = branch_commit(worktree, base, first).await?;
                let last = branch_commit(worktree, base, last).await?;
                if !git::is_ancestor(worktree, &first, &last).await? {
                    return Err(ThreadError::NoCommit(last));
                }
                (format!("{first}^"), last)
            }
        })
    }
}

/// `sha` as a full commit id, when it's one the branch added after `base`.
async fn branch_commit(
    worktree: &std::path::Path,
    base: &str,
    sha: &str,
) -> Result<String, ThreadError> {
    let missing = || ThreadError::NoCommit(sha.to_owned());
    if !is_sha(sha) {
        return Err(missing());
    }
    let commit = git::resolve(worktree, sha).await.map_err(|_| missing())?;
    let on_branch = commit != base
        && git::is_ancestor(worktree, base, &commit).await?
        && git::is_ancestor(worktree, &commit, HEAD).await?;
    if on_branch {
        Ok(commit)
    } else {
        Err(missing())
    }
}

/// Whether `name` is a commit id, full or short, and so can't be read as a git option.
fn is_sha(name: &str) -> bool {
    !name.is_empty() && name.len() <= 64 && name.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn text(path: &str, bytes: Option<Vec<u8>>) -> Result<Option<String>, ThreadError> {
    match bytes {
        Some(bytes) if bytes.len() > MAX_SIDE_BYTES => Err(ThreadError::TooBig(path.to_owned())),
        Some(bytes) => Ok(Some(String::from_utf8_lossy(&bytes).into_owned())),
        None => Ok(None),
    }
}

/// `git log --numstat` as `log_numstat` writes it, into commits with their line counts.
fn parse_log(log: &str) -> Vec<BranchCommit> {
    log.split(RECORD_SEPARATOR)
        .filter_map(|record| {
            let mut lines = record.lines();
            let mut fields = lines.next()?.split(FIELD_SEPARATOR);
            let sha = fields.next()?.to_owned();
            let subject = fields.next()?.to_owned();
            let author = fields.next()?.to_owned();
            let seconds: i64 = fields.next()?.trim().parse().ok()?;
            let (mut added, mut removed) = (0, 0);
            for stat in lines {
                let mut counts = stat.split('\t');
                // A binary file's counts are "-", which count as nothing.
                added += counts
                    .next()
                    .and_then(|n| n.parse::<u32>().ok())
                    .unwrap_or(0);
                removed += counts
                    .next()
                    .and_then(|n| n.parse::<u32>().ok())
                    .unwrap_or(0);
            }
            Some(BranchCommit {
                sha,
                subject,
                author,
                time: Millis(seconds * MILLIS_PER_SECOND),
                added,
                removed,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_each_commit_with_its_line_counts() {
        let log = "\u{1e}aaa111\u{1f}Fix the parser\u{1f}Ada\u{1f}1700000000\n\n3\t1\tsrc/a.rs\n-\t-\tlogo.png\n\u{1e}bbb222\u{1f}Start\u{1f}Bo\u{1f}1690000000\n\n10\t0\tREADME.md";
        assert_eq!(
            parse_log(log),
            [
                BranchCommit {
                    sha: "aaa111".into(),
                    subject: "Fix the parser".into(),
                    author: "Ada".into(),
                    time: Millis(1_700_000_000_000),
                    added: 3,
                    removed: 1,
                },
                BranchCommit {
                    sha: "bbb222".into(),
                    subject: "Start".into(),
                    author: "Bo".into(),
                    time: Millis(1_690_000_000_000),
                    added: 10,
                    removed: 0,
                },
            ]
        );
    }

    #[test]
    fn only_hex_names_pass_as_commits() {
        assert!(is_sha("a1b2c3"));
        assert!(!is_sha("--output=x"));
        assert!(!is_sha("HEAD"));
        assert!(!is_sha(""));
    }
}
