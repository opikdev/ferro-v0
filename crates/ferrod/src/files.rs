//! A thread's worktree as files: which there are, and what one holds.

use std::collections::BTreeMap;
use std::io::{self, Read as _};
use std::path::{Component, Path};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use ferro_protocol::{FileContent, FileStatus, WorktreeFile};

use crate::git::{self, GitError};

/// A plain folder lists at most this many files, so a huge one can't stall the app.
const MAX_PLAIN_FILES: usize = 20_000;
/// Folders a plain folder's list leaves out, as a `.gitignore` usually would.
const SKIPPED_FOLDERS: [&str; 6] = [
    "node_modules",
    "target",
    "dist",
    "build",
    "__pycache__",
    "venv",
];

/// Bytes of a file sent at most, so a huge log can't stall the app.
const MAX_READ_BYTES: usize = 1024 * 1024;
/// How far into a file to look for the NUL byte that marks it as binary, as git does.
const SNIFF_BYTES: usize = 8000;
/// Images up to this size are sent to be shown; bigger ones are only named.
const MAX_IMAGE_BYTES: usize = 8 * 1024 * 1024;
/// The images the app can show, by extension.
const IMAGE_TYPES: [(&str, &str); 6] = [
    ("png", "image/png"),
    ("jpg", "image/jpeg"),
    ("jpeg", "image/jpeg"),
    ("gif", "image/gif"),
    ("webp", "image/webp"),
    ("svg", "image/svg+xml"),
];

#[derive(Debug, thiserror::Error)]
pub(crate) enum FileError {
    #[error("{0} isn't a file in this worktree")]
    Outside(String),
    #[error("reading {path}: {source}")]
    Read { path: String, source: io::Error },
    #[error("listing the folder: {0}")]
    List(io::Error),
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

/// A plain folder's files, which git can't list: hidden ones and dependency folders are left
/// out, and so is anything past the first [`MAX_PLAIN_FILES`].
pub(crate) async fn list_plain(folder: &Path) -> Result<Vec<WorktreeFile>, FileError> {
    let folder = folder.to_owned();
    tokio::task::spawn_blocking(move || walk(&folder))
        .await
        .expect("walking a folder doesn't panic")
        .map_err(FileError::List)
}

fn walk(folder: &Path) -> io::Result<Vec<WorktreeFile>> {
    let mut found = Vec::new();
    let mut pending = vec![folder.to_owned()];
    while let Some(dir) = pending.pop() {
        for entry in std::fs::read_dir(&dir)? {
            let entry = entry?;
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if name.starts_with('.') {
                continue;
            }
            let kind = entry.file_type()?;
            if kind.is_dir() {
                if !SKIPPED_FOLDERS.contains(&name.as_ref()) {
                    pending.push(entry.path());
                }
            } else if kind.is_file() {
                let path = entry.path();
                let relative = path.strip_prefix(folder).unwrap_or(&path);
                found.push(relative.to_string_lossy().replace('\\', "/"));
                if found.len() == MAX_PLAIN_FILES {
                    pending.clear();
                    break;
                }
            }
        }
    }
    found.sort();
    Ok(found
        .into_iter()
        .map(|path| WorktreeFile { path, status: None })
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
        let image = image_type(&file);
        let limit = if image.is_some() {
            MAX_IMAGE_BYTES
        } else {
            MAX_READ_BYTES
        };
        let mut bytes = Vec::new();
        let opened = std::fs::File::open(&file).map_err(read_error)?;
        let size = opened.metadata().map_err(read_error)?.len();
        opened
            .take(u64::try_from(limit + 1).unwrap_or(u64::MAX))
            .read_to_end(&mut bytes)
            .map_err(read_error)?;
        Ok(match image {
            Some(_) if bytes.len() > MAX_IMAGE_BYTES => FileContent::Binary { size },
            Some(mime) => FileContent::Image {
                mime: mime.to_owned(),
                data: BASE64.encode(&bytes),
                size,
            },
            None => content(&bytes, size),
        })
    })
    .await
    .map_err(|join| FileError::Read {
        path: String::new(),
        source: io::Error::other(join),
    })?
}

fn image_type(file: &Path) -> Option<&'static str> {
    let extension = file.extension()?.to_str()?.to_ascii_lowercase();
    IMAGE_TYPES
        .iter()
        .find(|(known, _)| *known == extension)
        .map(|(_, mime)| *mime)
}

/// `bytes` is the file's start, `size` its whole length.
fn content(bytes: &[u8], size: u64) -> FileContent {
    if bytes[..bytes.len().min(SNIFF_BYTES)].contains(&0) {
        return FileContent::Binary { size };
    }
    let truncated = bytes.len() > MAX_READ_BYTES;
    let shown = &bytes[..bytes.len().min(MAX_READ_BYTES)];
    FileContent::Text {
        text: String::from_utf8_lossy(shown).into_owned(),
        truncated,
        size,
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
            content(b"hi\n", 3),
            FileContent::Text {
                text: "hi\n".into(),
                truncated: false,
                size: 3
            }
        );
        assert_eq!(content(b"PNG\0\x01", 5), FileContent::Binary { size: 5 });
        let long = vec![b'a'; MAX_READ_BYTES + 1];
        assert!(matches!(
            content(&long, 5_000_000),
            FileContent::Text { truncated: true, ref text, size: 5_000_000 } if text.len() == 1024 * 1024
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
                truncated: false,
                size: 3
            }
        );
    }

    #[tokio::test]
    async fn sends_an_image_to_show_and_only_names_a_huge_one() {
        let dir = tempfile::tempdir().expect("a temp dir");
        std::fs::write(dir.path().join("shot.PNG"), b"\x89PNG\0").expect("an image");
        std::fs::write(dir.path().join("huge.png"), vec![0; MAX_IMAGE_BYTES + 1])
            .expect("a huge image");

        assert_eq!(
            read(dir.path(), "shot.PNG").await.expect("reads"),
            FileContent::Image {
                mime: "image/png".into(),
                data: "iVBORwA=".into(),
                size: 5
            }
        );
        assert_eq!(
            read(dir.path(), "huge.png").await.expect("reads"),
            FileContent::Binary {
                size: u64::try_from(MAX_IMAGE_BYTES + 1).expect("fits")
            }
        );
    }
}
