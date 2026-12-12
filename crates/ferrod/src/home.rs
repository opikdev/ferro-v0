use std::fs::{self, Permissions};
use std::io;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};

pub(crate) const HOME_ENV: &str = "FERRO_HOME";
const DEFAULT_DIR: &str = ".ferro";
const PRIVATE_DIR_MODE: u32 = 0o700;

/// Ferro's own folder, `~/.ferro` unless `FERRO_HOME` points elsewhere (tests, dev builds).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Home {
    root: PathBuf,
}

impl Home {
    #[must_use]
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self { root: root.into() }
    }

    #[must_use]
    pub fn from_env() -> Option<Self> {
        match std::env::var_os(HOME_ENV) {
            Some(root) if !root.is_empty() => Some(Self::new(root)),
            _ => std::env::home_dir().map(|home| Self::new(home.join(DEFAULT_DIR))),
        }
    }

    #[must_use]
    pub fn root(&self) -> &Path {
        &self.root
    }

    #[must_use]
    pub fn socket(&self) -> PathBuf {
        self.root.join("ferrod.sock")
    }

    #[must_use]
    pub fn pid_file(&self) -> PathBuf {
        self.root.join("ferrod.pid")
    }

    #[must_use]
    pub fn logs(&self) -> PathBuf {
        self.root.join("logs")
    }

    #[must_use]
    pub fn database(&self) -> PathBuf {
        self.root.join("ferro.db")
    }

    /// Downloaded models, such as the one dictation runs.
    #[must_use]
    pub fn models(&self) -> PathBuf {
        self.root.join("models")
    }

    /// Where each thread's checkout lives, under its project's name.
    #[must_use]
    pub fn worktrees(&self) -> PathBuf {
        self.root.join("worktrees")
    }

    /// Ferro's own copies of agent CLIs, a folder per provider.
    #[must_use]
    pub fn clis(&self) -> PathBuf {
        self.root.join("clis")
    }

    /// The last list fetched of agent CLI versions that work with Ferro.
    #[must_use]
    pub fn compat(&self) -> PathBuf {
        self.root.join("compat.json")
    }

    /// Files attached to messages, by thread.
    #[must_use]
    pub fn attachments(&self) -> PathBuf {
        self.root.join("attachments")
    }

    /// Creates the folder readable only by the user, since it holds the socket.
    pub fn prepare(&self) -> io::Result<()> {
        fs::create_dir_all(&self.root)?;
        fs::set_permissions(&self.root, Permissions::from_mode(PRIVATE_DIR_MODE))
    }
}
