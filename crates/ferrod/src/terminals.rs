//! Shells and dev servers running in threads' worktrees, and setup steps in the user's home,
//! each in its own pseudo-terminal.

pub(crate) mod dev_script;
mod output;
mod process;

use std::collections::HashMap;
use std::io::{Read as _, Write as _};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use ferro_protocol::{
    Millis, Notice, RpcError, SetupStep, Terminal, TerminalId, TerminalOutput, TerminalPurpose,
    TerminalScrollback, TerminalSize, TerminalState, ThreadId,
};
use nix::sys::signal::{Signal, killpg};
use tokio::sync::{broadcast, mpsc};

use self::output::{Decoder, Scrollback};
use self::process::{Launch, Process, Program};
use crate::threads::Workplace;

/// Bytes read from a terminal at once.
const READ_BYTES: usize = 16 * 1024;
/// Reads held between the reader thread and the pump; a full queue slows the program's output.
const READ_QUEUE: usize = 64;
/// Output gathered before it's sent, so a burst becomes one notice, not thousands.
const FLUSH_EVERY: Duration = Duration::from_millis(8);
/// Addresses kept per terminal; a dev server prints a few at most.
const MAX_URLS: usize = 4;
/// How often a quiet shell is checked for a command that started or finished without printing.
const BUSY_CHECK: Duration = Duration::from_millis(500);

#[derive(Debug, thiserror::Error)]
pub(crate) enum TerminalError {
    #[error("no terminal {0}")]
    NoTerminal(TerminalId),
    #[error(
        "Ferro found no dev server command. It looks for `dev = \"…\"` in .ferro/project.toml, \
         then a dev or start script in package.json."
    )]
    NoDevScript,
    #[error("setup steps run through setup.run")]
    SetupInThread,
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

/// What a terminal about to start runs, where, and for whom.
struct NewTerminal<'a> {
    thread: Option<ThreadId>,
    cwd: &'a Path,
    program: Program,
    purpose: TerminalPurpose,
    port: Option<u16>,
}

/// Every open terminal, oldest first.
pub(crate) struct Terminals {
    notices: broadcast::Sender<Notice>,
    open: Mutex<Vec<Arc<Session>>>,
    /// Each thread's dev server port, kept so its address survives a restart.
    ports: Mutex<HashMap<ThreadId, u16>>,
}

struct Session {
    info: Mutex<Terminal>,
    cwd: PathBuf,
    program: Program,
    process: Mutex<Process>,
    scrollback: Mutex<Scrollback>,
    /// Counts restarts, so the pump of a program that was replaced leaves the session alone.
    generation: AtomicU64,
    /// Set when the user stops it, so its ending reads as stopped rather than crashed.
    stopping: AtomicBool,
}

impl Terminals {
    pub(crate) fn new(notices: broadcast::Sender<Notice>) -> Self {
        Self {
            notices,
            open: Mutex::default(),
            ports: Mutex::default(),
        }
    }

    pub(crate) fn open(
        &self,
        thread: ThreadId,
        place: &Workplace,
        purpose: TerminalPurpose,
        size: TerminalSize,
    ) -> Result<Terminal, TerminalError> {
        let same = |session: &Session| {
            let info = lock(&session.info);
            info.thread == Some(thread) && info.purpose == purpose
        };
        if let Some(running) = self
            .sessions()
            .into_iter()
            .find(|session| same(session) && !lock(&session.info).state.ended())
        {
            lock(&running.process)
                .master
                .resize(process::pty_size(size))
                .map_err(TerminalError::Start)?;
            return Ok(lock(&running.info).clone());
        }

        let (program, port) = match purpose {
            TerminalPurpose::Shell => (Program::Shell, None),
            TerminalPurpose::DevServer => {
                let port = self.port_for(thread);
                let program = Program::DevServer {
                    port,
                    project: place.folder.clone(),
                    own: place.own,
                };
                (program, port)
            }
            TerminalPurpose::Setup => return Err(TerminalError::SetupInThread),
        };
        let new = NewTerminal {
            thread: Some(thread),
            cwd: &place.worktree,
            program,
            purpose,
            port,
        };
        self.start(new, size, same)
    }

    /// Runs a setup step in the user's home, in place of any setup step that came before.
    pub(crate) fn open_setup(
        &self,
        home: &Path,
        step: SetupStep,
        size: TerminalSize,
    ) -> Result<Terminal, TerminalError> {
        // Installing one agent while signing in to another is fine; the same step twice isn't.
        let command = step.command();
        let same =
            |session: &Session| matches!(session.program, Program::Setup(run) if run == command);
        for earlier in self.sessions().into_iter().filter(|session| same(session)) {
            earlier.stopping.store(true, Ordering::SeqCst);
            earlier.hang_up();
        }
        let program = Program::Setup(step.command());
        let new = NewTerminal {
            thread: None,
            cwd: home,
            program,
            purpose: TerminalPurpose::Setup,
            port: None,
        };
        self.start(new, size, same)
    }

    fn start(
        &self,
        new: NewTerminal<'_>,
        size: TerminalSize,
        same: impl Fn(&Session) -> bool,
    ) -> Result<Terminal, TerminalError> {
        let NewTerminal {
            thread,
            cwd,
            program,
            purpose,
            port,
        } = new;
        let (process, launch) = process::spawn(cwd, &program, size)?;
        let info = Terminal {
            id: TerminalId::new(),
            thread,
            purpose,
            command: launch.shown.clone(),
            state: first_state(purpose),
            exit_code: None,
            urls: Vec::new(),
            port,
            busy: false,
            started_at: Millis::now(),
        };
        let session = Arc::new(Session {
            info: Mutex::new(info.clone()),
            cwd: cwd.to_owned(),
            program,
            process: Mutex::new(process),
            scrollback: Mutex::default(),
            generation: AtomicU64::new(0),
            stopping: AtomicBool::new(false),
        });
        {
            // The ended one it replaces has nothing left to show.
            let mut open = lock(&self.open);
            open.retain(|old| !same(old));
            open.push(Arc::clone(&session));
        }
        tracing::info!(terminal = %info.id, ?thread, command = %info.command, "terminal opened");
        // Announced before it runs, so a program that ends at once can't be reported ended first.
        let _ = self.notices.send(Notice::TerminalUpdated(info.clone()));
        self.run(session, launch, 0);
        Ok(info)
    }

    /// Stops the terminal's program and starts it again in the same terminal, output cleared.
    pub(crate) fn restart(&self, id: TerminalId) -> Result<Terminal, TerminalError> {
        let session = self.session(id)?;
        let purpose = lock(&session.info).purpose;
        let size = lock(&session.process).size();
        let generation = session.generation.fetch_add(1, Ordering::SeqCst) + 1;
        session.hang_up();
        let (process, launch) = process::spawn(&session.cwd, &session.program, size)?;
        *lock(&session.process) = process;
        session.stopping.store(false, Ordering::SeqCst);
        lock(&session.scrollback).clear();
        let info = {
            let mut info = lock(&session.info);
            info.command.clone_from(&launch.shown);
            info.state = first_state(purpose);
            info.exit_code = None;
            info.urls.clear();
            info.busy = false;
            info.started_at = Millis::now();
            info.clone()
        };
        tracing::info!(terminal = %id, "terminal restarted");
        let _ = self.notices.send(Notice::TerminalUpdated(info.clone()));
        self.run(Arc::clone(&session), launch, generation);
        Ok(info)
    }

    /// Stops the terminal's program but keeps the terminal, so its output can still be read.
    pub(crate) fn stop(&self, id: TerminalId) -> Result<(), TerminalError> {
        let session = self.session(id)?;
        session.stopping.store(true, Ordering::SeqCst);
        session.hang_up();
        Ok(())
    }

    pub(crate) fn list(&self, thread: ThreadId) -> Vec<Terminal> {
        self.sessions()
            .iter()
            .map(|session| lock(&session.info).clone())
            .filter(|info| info.thread == Some(thread))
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
        let mut process = lock(&session.process);
        process.writer.write_all(data.as_bytes())?;
        process.writer.flush()?;
        Ok(())
    }

    pub(crate) fn resize(&self, id: TerminalId, size: TerminalSize) -> Result<(), TerminalError> {
        let session = self.session(id)?;
        lock(&session.process)
            .master
            .resize(process::pty_size(size))
            .map_err(TerminalError::Start)
    }

    /// Stops the terminal's program and forgets the terminal.
    pub(crate) fn close(&self, id: TerminalId) -> Result<(), TerminalError> {
        let session = self.session(id)?;
        lock(&self.open).retain(|open| !Arc::ptr_eq(open, &session));
        session.stopping.store(true, Ordering::SeqCst);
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
                .partition(|session| lock(&session.info).thread == Some(thread));
            *open = kept;
            closed
        };
        lock(&self.ports).remove(&thread);
        for session in closed {
            session.stopping.store(true, Ordering::SeqCst);
            session.hang_up();
        }
    }

    /// The thread's dev server port: the one it had while that's still free, else a new one.
    fn port_for(&self, thread: ThreadId) -> Option<u16> {
        let mut ports = lock(&self.ports);
        if let Some(&port) = ports.get(&thread)
            && process::port_is_free(port)
        {
            return Some(port);
        }
        let port = process::free_port()?;
        ports.insert(thread, port);
        Some(port)
    }

    fn run(&self, session: Arc<Session>, launch: Launch, generation: u64) {
        let (reads, received) = mpsc::channel(READ_QUEUE);
        let reader = launch.reader;
        std::thread::spawn(move || read(reader, &reads));
        tokio::spawn(pump(
            session,
            launch.child,
            received,
            self.notices.clone(),
            generation,
        ));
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
        if let Some(group) = lock(&self.process).group
            && let Err(error) = killpg(group, Signal::SIGHUP)
            && error != nix::errno::Errno::ESRCH
        {
            tracing::warn!(%error, "couldn't hang up on a terminal");
        }
    }

    fn current(&self, generation: u64) -> bool {
        self.generation.load(Ordering::SeqCst) == generation
    }
}

/// A dev server starts until it prints where it listens; a shell is ready at once.
fn first_state(purpose: TerminalPurpose) -> TerminalState {
    match purpose {
        TerminalPurpose::Shell | TerminalPurpose::Setup => TerminalState::Running,
        TerminalPurpose::DevServer => TerminalState::Starting,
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
    generation: u64,
) {
    let mut decoder = Decoder::default();
    loop {
        let first = match tokio::time::timeout(BUSY_CHECK, reads.recv()).await {
            Ok(Some(first)) => first,
            Ok(None) => break,
            Err(_) => {
                let busy = lock(&session.process).busy();
                if session.current(generation)
                    && let Some(info) = noticed(&session, Vec::new(), busy)
                {
                    let _ = notices.send(Notice::TerminalUpdated(info));
                }
                continue;
            }
        };
        let mut bytes = first;
        tokio::time::sleep(FLUSH_EVERY).await;
        while let Ok(more) = reads.try_recv() {
            bytes.extend_from_slice(&more);
        }
        let text = decoder.decode(&bytes);
        if text.is_empty() || !session.current(generation) {
            continue;
        }
        let (offset, urls) = {
            let mut scrollback = lock(&session.scrollback);
            (scrollback.push(&text), scrollback.local_urls())
        };
        let terminal = lock(&session.info).id;
        let _ = notices.send(Notice::TerminalOutput(TerminalOutput {
            terminal,
            offset,
            data: text,
        }));
        let busy = lock(&session.process).busy();
        if let Some(info) = noticed(&session, urls, busy) {
            let _ = notices.send(Notice::TerminalUpdated(info));
        }
    }

    let status = tokio::task::spawn_blocking(move || child.wait()).await;
    if !session.current(generation) {
        return;
    }
    let exit_code = match status {
        Ok(Ok(status)) => process::exit_code(&status),
        _ => None,
    };
    let info = {
        let mut info = lock(&session.info);
        info.exit_code = exit_code;
        info.busy = false;
        info.state = if session.stopping.load(Ordering::SeqCst) {
            TerminalState::Stopped
        } else if exit_code == Some(0) {
            TerminalState::Exited
        } else {
            TerminalState::Crashed
        };
        info.clone()
    };
    tracing::info!(terminal = %info.id, code = ?info.exit_code, state = ?info.state, "terminal ended");
    let _ = notices.send(Notice::TerminalUpdated(info));
}

/// Takes in the addresses and busy state the latest output shows; returns the terminal if that
/// changed it.
fn noticed(session: &Session, urls: Vec<String>, busy: bool) -> Option<Terminal> {
    let mut info = lock(&session.info);
    let before = info.clone();
    for url in urls {
        if info.urls.len() < MAX_URLS && !info.urls.contains(&url) {
            info.urls.push(url);
        }
    }
    if info.state == TerminalState::Starting && !info.urls.is_empty() {
        info.state = TerminalState::Running;
    }
    if info.purpose == TerminalPurpose::Shell {
        info.busy = busy;
    }
    (*info != before).then(|| info.clone())
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().expect("lock poisoned")
}
