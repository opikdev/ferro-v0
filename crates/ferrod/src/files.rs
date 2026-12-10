//! A thread's worktree as files: which there are, and what one holds.

use std::collections::BTreeMap;
use std::io::{self, Read as _};
use std::path::{Component, Path};

use ferro_protocol::{FileContent, FileStatus, WorktreeFile};

use crate::git::{self, GitError};

/// Bytes of a file sent at most, so a huge log can't stall the app.
const MAX_READ_BYTES: usize = 1024 * 1024;
/// How far into a file to look for the NUL byte that marks it as binary, as git does.
const SNIFF_BYTES: usize = 8000;

#[derive(Debug, thiserror::Error)]
pub(crate) enum FileError {
    #[error("{0} isn't a file in this worktree")]
    Outside(String),
    #[error("reading {path}: {source}")]
    Read { path: String, source: io::Error },
    #[error(transparent)]
    Git(#[from] GitError),
}

pub(crate) async fn list(worktree: &Path) -> Result<Vec<WorktreeFile>, FileError> {
    let mut files: BTreeMap<String, Option<FileStatus>> = git::files(worktree)
        .await?
        .into_iter()
        .map(|path| (path, None))
        .collect();
    for (path, status) in statuses(&git::status(worktree).await?) {
        files.insert(path, Some(status));
    }
    Ok(files
        .into_iter()
        .map(|(path, status)| WorktreeFile { path, status })
        .collect())
}

/// Reads a file of the worktree, refusing any path that leads out of it.
pub(crate) async fn read(worktree: &Path, path: &str) -> Result<FileContent, FileError> {
    let outside = || FileError::Outside(path.to_owned());
    let relative = Path::new(path);
    if !relative
        .components()
        .all(|part| matches!(part, Component::Normal(_)))
    {
        return Err(outside());
    }
    let worktree = worktree.to_owned();
    let path = path.to_owned();
    tokio::task::spawn_blocking(move || {
        let read_error = |source| FileError::Read {
            path: path.clone(),
            source,
        };
        let root = worktree.canonicalize().map_err(read_error)?;
        // A symlink inside the worktree can still point out of it.
        let file = root.join(&path).canonicalize().map_err(read_error)?;
        if !file.starts_with(&root) {
            return Err(FileError::Outside(path.clone()));
        }
        let mut bytes = Vec::new();
        std::fs::File::open(&file)
            .and_then(|opened| {
                opened
                    .take(u64::try_from(MAX_READ_BYTES + 1).unwrap_or(u64::MAX))
                    .read_to_end(&mut bytes)
            })
            .map_err(read_error)?;
        Ok(content(&bytes))
    })
    .await
    .map_err(|join| FileError::Read {
        path: String::new(),
        source: io::Error::other(join),
    })?
}

fn content(bytes: &[u8]) -> FileContent {
    if bytes[..bytes.len().min(SNIFF_BYTES)].contains(&0) {
        return FileContent::Binary;
    }
    let truncated = bytes.len() > MAX_READ_BYTES;
    let shown = &bytes[..bytes.len().min(MAX_READ_BYTES)];
    FileContent::Text {
        text: String::from_utf8_lossy(shown).into_owned(),
        truncated,
    }
}

/// Reads `git status --porcelain=v1 -z` into each changed path and how it changed.
fn statuses(porcelain: &str) -> Vec<(String, FileStatus)> {
    let mut entries = porcelain.split('\0').filter(|entry| !entry.is_empty());
    let mut changed = Vec::new();
    while let Some(entry) = entries.next() {
        let Some((code, path)) = entry.split_at_checked(3) else {
            continue;
        };
        let mut codes = code.chars();
        let (staged, unstaged) = (codes.next(), codes.next());
        let status = match (staged, unstaged) {
            (Some('?' | 'A'), _) => FileStatus::Added,
            (Some('R'), _) => {
                // A rename carries the old path as the next entry.
                entries.next();
                FileStatus::Renamed
            }
            (Some('D'), _) | (_, Some('D')) => FileStatus::Deleted,
            _ => FileStatus::Modified,
        };
        changed.push((path.to_owned(), status));
    }
    changed
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_each_kind_of_change_from_git_status() {
        let porcelain = " M src/calc.py\0?? notes.txt\0A  new.rs\0R  moved.rs\0old.rs\0 D gone.md\0D  staged-gone.md\0";
        assert_eq!(
            statuses(porcelain),
            [
                ("src/calc.py".to_owned(), FileStatus::Modified),
                ("notes.txt".to_owned(), FileStatus::Added),
                ("new.rs".to_owned(), FileStatus::Added),
                ("moved.rs".to_owned(), FileStatus::Renamed),
                ("gone.md".to_owned(), FileStatus::Deleted),
                ("staged-gone.md".to_owned(), FileStatus::Deleted),
            ]
        );
    }

    #[test]
    fn tells_text_from_binary_and_cuts_long_files() {
        assert_eq!(
            content(b"hi\n"),
            FileContent::Text {
                text: "hi\n".into(),
                truncated: false
            }
        );
        assert_eq!(content(b"PNG\0\x01"), FileContent::Binary);
        let long = vec![b'a'; MAX_READ_BYTES + 1];
        assert!(matches!(
            content(&long),
            FileContent::Text { truncated: true, ref text } if text.len() == 1024 * 1024
        ));
    }

    #[tokio::test]
    async fn refuses_paths_that_leave_the_worktree() {
        let dir = tempfile::tempdir().expect("a temp dir");
        let worktree = dir.path().join("worktree");
        std::fs::create_dir(&worktree).expect("a worktree folder");
        std::fs::write(dir.path().join("secret"), "no").expect("a file outside");
        std::os::unix::fs::symlink(dir.path().join("secret"), worktree.join("link"))
            .expect("a symlink out");
        std::fs::write(worktree.join("inside.txt"), "yes").expect("a file inside");

        for path in ["../secret", "/etc/hosts", "link"] {
            assert!(
                matches!(read(&worktree, path).await, Err(FileError::Outside(_))),
                "{path}"
            );
        }
        assert_eq!(
            read(&worktree, "inside.txt").await.expect("reads"),
            FileContent::Text {
                text: "yes".into(),
                truncated: false
            }
        );
    }
}
