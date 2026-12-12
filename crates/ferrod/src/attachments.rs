//! Files the user attaches to messages. Each waits under `staged/` until its message is sent,
//! then moves to its thread's folder, which goes when the thread is deleted.

use std::fmt::Write as _;
use std::io;
use std::path::{Path, PathBuf};
use std::time::Duration;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use ferro_protocol::{Attachment, AttachmentId, ThreadId};
use tokio::fs;

/// Large enough for screenshots, logs and documents; larger files are better named by path.
const MAX_BYTES: usize = 25 * 1024 * 1024;
const STAGED: &str = "staged";
/// How long a file not sent waits: long enough for a draft left over a weekend.
pub(crate) const STAGED_KEPT: Duration = Duration::from_hours(7 * 24);

#[derive(Debug, thiserror::Error)]
pub(crate) enum AttachmentError {
    #[error("“{0}” is over 25 MB; mention its path instead")]
    TooBig(String),
    #[error("an attachment needs a file name")]
    NoName,
    #[error("the attachment's data isn't base64")]
    NotBase64,
    #[error("there's no attachment {0} waiting to be sent")]
    Missing(AttachmentId),
    #[error("keeping the attachment: {0}")]
    Io(#[from] io::Error),
}

pub(crate) struct Attachments {
    root: PathBuf,
}

impl Attachments {
    pub(crate) fn new(root: PathBuf) -> Self {
        Self { root }
    }

    /// Where every attachment lives, which agents are allowed to read.
    pub(crate) fn root(&self) -> &Path {
        &self.root
    }

    pub(crate) async fn add(&self, name: &str, data: &str) -> Result<Attachment, AttachmentError> {
        let name = file_name(name)?;
        // base64 grows data by a third, so this refuses an oversized file before decoding it.
        if data.len() / 4 * 3 > MAX_BYTES {
            return Err(AttachmentError::TooBig(name));
        }
        let bytes = STANDARD
            .decode(data)
            .map_err(|_| AttachmentError::NotBase64)?;
        if bytes.len() > MAX_BYTES {
            return Err(AttachmentError::TooBig(name));
        }
        let id = AttachmentId::new();
        let folder = self.root.join(STAGED).join(id.to_string());
        fs::create_dir_all(&folder).await?;
        let path = folder.join(&name);
        fs::write(&path, &bytes).await?;
        Ok(Attachment {
            id,
            name,
            path,
            size: bytes.len() as u64,
        })
    }

    /// Removes staged files older than `age`: a draft let go, or a file taken off one, leaves
    /// its file behind.
    pub(crate) fn prune_staged(&self, age: Duration) -> io::Result<()> {
        let staged = self.root.join(STAGED);
        let entries = match std::fs::read_dir(&staged) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
            entries => entries?,
        };
        for entry in entries {
            let entry = entry?;
            let modified = entry.metadata()?.modified()?;
            if modified.elapsed().unwrap_or_default() >= age {
                std::fs::remove_dir_all(entry.path())?;
            }
        }
        Ok(())
    }

    /// Moves staged attachments into `thread`'s folder, in the order given.
    pub(crate) async fn adopt(
        &self,
        thread: ThreadId,
        ids: &[AttachmentId],
    ) -> Result<Vec<Attachment>, AttachmentError> {
        let mut adopted = Vec::with_capacity(ids.len());
        for &id in ids {
            let folder = self.thread_folder(thread).join(id.to_string());
            // Resending a message sends the files it already took to the thread.
            let name = if let Some(name) = only_file(&folder).await {
                name
            } else {
                let staged = self.root.join(STAGED).join(id.to_string());
                let name = only_file(&staged)
                    .await
                    .ok_or(AttachmentError::Missing(id))?;
                fs::create_dir_all(self.thread_folder(thread)).await?;
                fs::rename(&staged, &folder).await?;
                name
            };
            let path = folder.join(&name);
            let size = fs::metadata(&path).await?.len();
            adopted.push(Attachment {
                id,
                name,
                path,
                size,
            });
        }
        Ok(adopted)
    }

    pub(crate) async fn remove_thread(&self, thread: ThreadId) -> io::Result<()> {
        match fs::remove_dir_all(self.thread_folder(thread)).await {
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
            other => other,
        }
    }

    /// Copies `from`'s files for `to`, a fork of it. The folders copied from and to, when
    /// `from` has any files.
    pub(crate) async fn copy_thread(
        &self,
        from: ThreadId,
        to: ThreadId,
    ) -> io::Result<Option<(String, String)>> {
        let source = self.thread_folder(from);
        if !source.is_dir() {
            return Ok(None);
        }
        let target = self.thread_folder(to);
        // Each file sits alone in a folder named for its id.
        let mut ids = fs::read_dir(&source).await?;
        while let Some(id) = ids.next_entry().await? {
            let folder = target.join(id.file_name());
            fs::create_dir_all(&folder).await?;
            let mut files = fs::read_dir(id.path()).await?;
            while let Some(file) = files.next_entry().await? {
                fs::copy(file.path(), folder.join(file.file_name())).await?;
            }
        }
        Ok(Some((
            source.to_string_lossy().into_owned(),
            target.to_string_lossy().into_owned(),
        )))
    }

    fn thread_folder(&self, thread: ThreadId) -> PathBuf {
        self.root.join(thread.to_string())
    }
}

/// The message as the agent gets it: the user's words, then where to read each file.
pub(crate) fn with_attachments(prompt: &str, attachments: &[Attachment]) -> String {
    if attachments.is_empty() {
        return prompt.to_owned();
    }
    let mut text = format!("{prompt}\n\nAttached files, to read from these paths:");
    for attachment in attachments {
        write!(text, "\n- {}", attachment.path.display()).expect("writing to a String");
    }
    text
}

/// Just the name, so a path in it can't place the file elsewhere.
fn file_name(name: &str) -> Result<String, AttachmentError> {
    Path::new(name.trim())
        .file_name()
        .and_then(|name| name.to_str())
        .map(str::to_owned)
        .ok_or(AttachmentError::NoName)
}

async fn only_file(folder: &Path) -> Option<String> {
    let mut entries = fs::read_dir(folder).await.ok()?;
    let entry = entries.next_entry().await.ok()??;
    entry.file_name().into_string().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_keeps_only_its_last_part() {
        assert_eq!(
            file_name("../../etc/passwd").ok().as_deref(),
            Some("passwd")
        );
        assert_eq!(file_name(" shot.png ").ok().as_deref(), Some("shot.png"));
        assert!(matches!(file_name(".."), Err(AttachmentError::NoName)));
        assert!(matches!(file_name(""), Err(AttachmentError::NoName)));
    }

    #[tokio::test]
    async fn pruning_lets_go_of_old_staged_files_only() {
        let dir = tempfile::tempdir().expect("a temp dir");
        let attachments = Attachments::new(dir.path().to_path_buf());
        let kept = attachments.add("a.txt", "eA==").await.expect("added");

        attachments.prune_staged(STAGED_KEPT).expect("pruned");
        assert!(kept.path.exists(), "a fresh file stays");
        attachments.prune_staged(Duration::ZERO).expect("pruned");
        assert!(!kept.path.exists(), "an old one goes");
    }

    #[test]
    fn the_agent_hears_where_each_file_is() {
        let attachment = Attachment {
            id: AttachmentId::new(),
            name: "shot.png".to_owned(),
            path: PathBuf::from("/home/.ferro/attachments/t/a/shot.png"),
            size: 3,
        };
        assert_eq!(with_attachments("Fix this", &[]), "Fix this");
        assert_eq!(
            with_attachments("Fix this", &[attachment]),
            "Fix this\n\nAttached files, to read from these paths:\n- \
             /home/.ferro/attachments/t/a/shot.png"
        );
    }
}
