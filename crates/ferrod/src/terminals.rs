//! Shells and dev servers running in threads' worktrees, each in its own pseudo-terminal.

mod dev_script;
mod output;

use std::io::{Read as _, Write as _};
use std::net::TcpListener;
use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use ferro_protocol::{
    Notice, RpcError, Terminal, TerminalId, TerminalOutput, TerminalPurpose, TerminalScrollback,
    TerminalSize, ThreadId,
};
use nix::sys::signal::{Signal, killpg};
use nix::unistd::Pid;
use portable_pty::{CommandBuilder, MasterPty, PtySize, native_pty_system};
use tokio::sync::{broadcast, mpsc};

use self::output::{Decoder, Scrollback};

/// Bytes read from a terminal at once.
const READ_BYTES: usize = 16 * 1024;
/// Reads held between the reader thread and the pump; a full queue slows the program's output.
const READ_QUEUE: usize = 64;
/// Output gathered before it's sent, so a burst becomes one notice, not thousands.
const FLUSH_EVERY: Duration = Duration::from_millis(8);
const FALLBACK_SHELL: &str = "/bin/zsh";

#[derive(Debug, thiserror::Error)]
pub(crate) enum TerminalError {
    #[error("no terminal {0}")]
    NoTerminal(TerminalId),
    #[error("Ferro found no dev or start script in this worktree's package.json")]
    NoDevScript,
    #[error("starting the terminal: {0}")]
    Start(anyhow::Error),
    #[error("talking to the terminal: {0}")]
    Io(#[from] std::io::Error),
}

impl From<TerminalError> for RpcError {
    fn from(error: TerminalError) -> Self {
        Self::server(error.to_string())
    }
}

/// Every open terminal, oldest first.
pub(crate) struct Terminals {
    notices: broadcast::Sender<Notice>,
    open: Mutex<Vec<Arc<Session>>>,
}

struct Session {
    info: Mutex<Terminal>,
    master: Mutex<Box<dyn MasterPty + Send>>,
    writer: Mutex<Box<dyn std::io::Write + Send>>,
    scrollback: Mutex<Scrollback>,
    /// The process group the program leads, so stopping it stops what it started too.
    group: Option<Pid>,
}

impl Terminals {
    pub(crate) fn new(notices: broadcast::Sender<Notice>) -> Self {
        Self {
            notices,
            open: Mutex::default(),
        }
    }

    pub(crate) fn open(
        &self,
        thread: ThreadId,
        worktree: &Path,
        purpose: TerminalPurpose,
        size: TerminalSize,
    ) -> Result<Terminal, TerminalError> {
        if let Some(running) = self.sessions().into_iter().find(|session| {
            let info = lock(&session.info);
            info.thread == thread && info.purpose == purpose && !info.ended
        }) {
            lock(&running.master)
                .resize(pty_size(size))
                .map_err(TerminalError::Start)?;
            return Ok(lock(&running.info).clone());
        }

        let shell = std::env::var("SHELL").unwrap_or_else(|_| FALLBACK_SHELL.to_owned());
        let mut command = CommandBuilder::new(&shell);
        let shown = match purpose {
            TerminalPurpose::Shell => {
                command.arg("-l");
                Path::new(&shell)
                    .file_name()
                    .map_or_else(|| shell.clone(), |name| name.to_string_lossy().into_owned())
            }
            TerminalPurpose::DevServer => {
                let dev = dev_script::dev_command(worktree).ok_or(TerminalError::NoDevScript)?;
                // Through a login shell, so the PATH has the user's node and package manager.
                command.args(["-lc", &dev]);
                if let Some(port) = free_port() {
                    command.env("PORT", port.to_string());
                }
                dev
            }
        };
        command.cwd(worktree);
        command.env("TERM", "xterm-256color");
        command.env("COLORTERM", "truecolor");
        command.env("TERM_PROGRAM", "Ferro");

        let pair = native_pty_system()
            .openpty(pty_size(size))
            .map_err(TerminalError::Start)?;
        let child = pair
            .slave
            .spawn_command(command)
            .map_err(TerminalError::Start)?;
        drop(pair.slave);
        let reader = pair
            .master
            .try_clone_reader()
            .map_err(TerminalError::Start)?;
        let writer = pair.master.take_writer().map_err(TerminalError::Start)?;

        let info = Terminal {
            id: TerminalId::new(),
            thread,
            purpose,
            command: shown,
            exit_code: None,
            ended: false,
            url: None,
        };
        let session = Arc::new(Session {
            info: Mutex::new(info.clone()),
            master: Mutex::new(pair.master),
            writer: Mutex::new(writer),
            scrollback: Mutex::default(),
            group: child
                .process_id()
                .and_then(|pid| i32::try_from(pid).ok())
                .map(Pid::from_raw),
        });
        lock(&self.open).push(Arc::clone(&session));
        tracing::info!(terminal = %info.id, %thread, command = %info.command, "terminal opened");

        let (reads, received) = mpsc::channel(READ_QUEUE);
        std::thread::spawn(move || read(reader, &reads));
        tokio::spawn(pump(session, child, received, self.notices.clone()));
        let _ = self.notices.send(Notice::TerminalUpdated(info.clone()));
        Ok(info)
    }

    pub(crate) fn list(&self, thread: ThreadId) -> Vec<Terminal> {
        self.sessions()
            .iter()
            .map(|session| lock(&session.info).clone())
            .filter(|info| info.thread == thread)
            .collect()
    }

    pub(crate) fn scrollback(&self, id: TerminalId) -> Result<TerminalScrollback, TerminalError> {
        let session = self.session(id)?;
        let scrollback = lock(&session.scrollback);
        Ok(TerminalScrollback {
            data: scrollback.text().to_owned(),
            end: scrollback.end(),
        })
    }

    pub(crate) fn write(&self, id: TerminalId, data: &str) -> Result<(), TerminalError> {
        let session = self.session(id)?;
        let mut writer = lock(&session.writer);
        writer.write_all(data.as_bytes())?;
        writer.flush()?;
        Ok(())
    }

    pub(crate) fn resize(&self, id: TerminalId, size: TerminalSize) -> Result<(), TerminalError> {
        let session = self.session(id)?;
        lock(&session.master)
            .resize(pty_size(size))
            .map_err(TerminalError::Start)
    }

    pub(crate) fn close(&self, id: TerminalId) -> Result<(), TerminalError> {
        let session = self.session(id)?;
        lock(&self.open).retain(|open| !Arc::ptr_eq(open, &session));
        session.hang_up();
        tracing::info!(terminal = %id, "terminal closed");
        Ok(())
    }

    /// Closes every terminal of a thread, as when its worktree goes away.
    pub(crate) fn close_thread(&self, thread: ThreadId) {
        let closed: Vec<Arc<Session>> = {
            let mut open = lock(&self.open);
            let (closed, kept) = open
                .drain(..)
                .partition(|session| lock(&session.info).thread == thread);
            *open = kept;
            closed
        };
        for session in closed {
            session.hang_up();
        }
    }

    fn sessions(&self) -> Vec<Arc<Session>> {
        lock(&self.open).clone()
    }

    fn session(&self, id: TerminalId) -> Result<Arc<Session>, TerminalError> {
        self.sessions()
            .into_iter()
            .find(|session| lock(&session.info).id == id)
            .ok_or(TerminalError::NoTerminal(id))
    }
}

impl Drop for Terminals {
    fn drop(&mut self) {
        for session in self.sessions() {
            session.hang_up();
        }
    }
}

impl Session {
    /// Hangs up on the program and everything it started, as closing a terminal window does.
    fn hang_up(&self) {
        if let Some(group) = self.group
            && let Err(error) = killpg(group, Signal::SIGHUP)
            && error != nix::errno::Errno::ESRCH
        {
            tracing::warn!(%error, "couldn't hang up on a terminal");
        }
    }
}

/// Reads the terminal until it closes. Blocking, so it runs on its own thread.
fn read(mut reader: Box<dyn std::io::Read + Send>, reads: &mpsc::Sender<Vec<u8>>) {
    let mut buffer = vec![0; READ_BYTES];
    loop {
        match reader.read(&mut buffer) {
            Ok(0) | Err(_) => return,
            Ok(read) => {
                if reads.blocking_send(buffer[..read].to_vec()).is_err() {
                    return;
                }
            }
        }
    }
}

/// Sends what the terminal prints to every client, then reports how it ended.
async fn pump(
    session: Arc<Session>,
    mut child: Box<dyn portable_pty::Child + Send + Sync>,
    mut reads: mpsc::Receiver<Vec<u8>>,
    notices: broadcast::Sender<Notice>,
) {
    let mut decoder = Decoder::default();
    while let Some(first) = reads.recv().await {
        let mut bytes = first;
        tokio::time::sleep(FLUSH_EVERY).await;
        while let Ok(more) = reads.try_recv() {
            bytes.extend_from_slice(&more);
        }
        let text = decoder.decode(&bytes);
        if text.is_empty() {
            continue;
        }
        let (offset, url) = {
            let mut scrollback = lock(&session.scrollback);
            let offset = scrollback.push(&text);
            let needs_url = lock(&session.info).url.is_none();
            (offset, needs_url.then(|| scrollback.local_url()).flatten())
        };
        let terminal = lock(&session.info).id;
        let _ = notices.send(Notice::TerminalOutput(TerminalOutput {
            terminal,
            offset,
            data: text,
        }));
        if let Some(url) = url {
            let info = {
                let mut info = lock(&session.info);
                info.url = Some(url);
                info.clone()
            };
            let _ = notices.send(Notice::TerminalUpdated(info));
        }
    }

    let status = tokio::task::spawn_blocking(move || child.wait()).await;
    let info = {
        let mut info = lock(&session.info);
        info.ended = true;
        info.exit_code = match status {
            Ok(Ok(status)) if status.signal().is_none() => i32::try_from(status.exit_code()).ok(),
            _ => None,
        };
        info.clone()
    };
    tracing::info!(terminal = %info.id, code = ?info.exit_code, "terminal ended");
    let _ = notices.send(Notice::TerminalUpdated(info));
}

/// A port no one listens on now, for a dev server that reads `PORT`.
fn free_port() -> Option<u16> {
    let listener = TcpListener::bind(("127.0.0.1", 0)).ok()?;
    Some(listener.local_addr().ok()?.port())
}

fn pty_size(size: TerminalSize) -> PtySize {
    PtySize {
        rows: size.rows,
        cols: size.cols,
        pixel_width: 0,
        pixel_height: 0,
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().expect("lock poisoned")
}
