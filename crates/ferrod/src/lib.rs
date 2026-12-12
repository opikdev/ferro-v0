//! `ferrod`, Ferro's daemon. It owns all work, so agents keep running when the app's window closes.
//! Clients speak JSON-RPC 2.0 over a WebSocket on a unix socket in [`Home`].

mod agents;
mod ansi;
mod attachments;
mod changes;
mod clis;
mod clone;
mod compat;
mod connection;
mod daemon;
mod files;
mod git;
mod home;
mod identity;
mod lifecycle;
mod lock;
mod logging;
mod mcp;
mod package_json;
mod project_config;
mod providers;
mod readiness;
mod setup;
mod speech;
mod stations;
mod store;
mod suggest;
mod terminals;
mod threads;

use std::collections::HashMap;
use std::fs::{self, Permissions};
use std::io;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use axum::routing::get;
use ferro_protocol::Provider;
use tokio::net::UnixListener;
use tokio::sync::{broadcast, watch};
use tokio_util::sync::CancellationToken;

use crate::compat::Compat;
use crate::daemon::Daemon;
use crate::lifecycle::Activity;
use crate::lock::InstanceLock;
use crate::providers::Providers;
use crate::speech::{PARAKEET, Speech};
use crate::store::Store;
use crate::terminals::Terminals;
use crate::threads::{ForgeOptions, Threads};

pub use clis::{INSTALL_COMMAND as INSTALL_CLI_COMMAND, install as install_cli};
pub use compat::COMPAT_URL;
pub use home::Home;
pub use logging::init_logging;
pub use mcp::{COMMAND as TOOLS_COMMAND, serve as serve_tools};
pub use store::StoreError;

/// `sun_path` on macOS holds 104 bytes including the trailing NUL.
const MAX_SOCKET_PATH_BYTES: usize = 103;
const SOCKET_MODE: u32 = 0o600;
/// How long running connections get to finish their last reply once shutdown starts.
const SHUTDOWN_GRACE: Duration = Duration::from_secs(2);
/// Notifications a slow client may fall behind by before it's disconnected to catch up.
const NOTICE_BUFFER: usize = 4096;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Options {
    /// The daemon exits after this long with no client connected and no agent working.
    pub idle_timeout: Duration,
    /// Where to find a provider's CLI instead of on the user's `PATH`.
    pub providers: HashMap<Provider, PathBuf>,
    /// Where to find GitHub's `gh` CLI instead of on the user's `PATH`.
    pub gh: Option<PathBuf>,
    /// How often an open pull request's CI is looked at.
    pub pr_poll: Duration,
    /// The `ferrod` that serves agents the Board's tools with `ferrod mcp`; without it, agents get none.
    pub tool_program: Option<PathBuf>,
    /// Where git's identity and agent CLIs' sessions are read from instead of the user's home.
    pub user_home: Option<PathBuf>,
    /// Where the list of agent CLI versions that work is refreshed from; without it, the list
    /// Ferro shipped with or last fetched is used.
    pub compat_url: Option<String>,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            idle_timeout: Duration::from_secs(30),
            providers: HashMap::new(),
            gh: None,
            pr_poll: Duration::from_secs(30),
            tool_program: None,
            user_home: None,
            compat_url: None,
        }
    }
}

#[derive(Debug, thiserror::Error)]
pub enum RunError {
    #[error("ferrod is already running (pid {pid})")]
    AlreadyRunning { pid: String },
    #[error("socket path is longer than {MAX_SOCKET_PATH_BYTES} bytes: {0}")]
    SocketPathTooLong(String),
    #[error(transparent)]
    Store(#[from] StoreError),
    #[error(transparent)]
    Io(#[from] io::Error),
}

/// Serves clients until asked to shut down, signalled, or idle for `options.idle_timeout`.
pub async fn run(home: &Home, options: Options) -> Result<(), RunError> {
    home.prepare()?;
    let _lock = InstanceLock::acquire(&home.pid_file())?;
    let socket = home.socket();
    let listener = bind(&socket)?;
    tracing::info!(socket = %socket.display(), pid = std::process::id(), "listening");

    let store = Store::open(&home.database())?;
    let activity = Arc::new(watch::Sender::new(Activity::default()));
    let (notices, _) = broadcast::channel(NOTICE_BUFFER);
    let terminals = Arc::new(Terminals::new(notices.clone()));
    let speech = Arc::new(Speech::new(&home.models(), PARAKEET, notices.clone()));
    let compat = Arc::new(Compat::load(home.compat()));
    if let Some(url) = options.compat_url {
        Arc::clone(&compat).keep_fresh(url);
    }
    let threads = Threads::open(
        store,
        home,
        Providers::new(options.providers, compat, home.clis()),
        notices,
        Arc::clone(&activity),
        Arc::clone(&terminals),
        ForgeOptions {
            gh: options.gh,
            poll: options.pr_poll,
        },
    )
    .map_err(StoreError::from)?
    .with_tools(options.tool_program)
    .with_user_home(options.user_home);
    let threads = Arc::new(threads);
    threads.resume_lines().map_err(StoreError::from)?;
    threads.start_scheduling();

    let shutdown = CancellationToken::new();
    let daemon = Arc::new(Daemon::new(
        shutdown.clone(),
        Arc::clone(&activity),
        Arc::clone(&threads),
        terminals,
        speech,
    ));
    let mut clients = activity.subscribe();
    tokio::spawn(lifecycle::exit_when_idle(
        activity.subscribe(),
        options.idle_timeout,
        shutdown.clone(),
    ));
    let signals = tokio::spawn(lifecycle::exit_on_signal(shutdown.clone()));

    let router = Router::new()
        .route("/", get(connection::upgrade))
        .with_state(daemon);
    let served = axum::serve(listener, router)
        .with_graceful_shutdown(shutdown.clone().cancelled_owned())
        .await;
    shutdown.cancel();

    threads.stop_all().await;

    let drained = tokio::time::timeout(
        SHUTDOWN_GRACE,
        clients.wait_for(|activity| activity.clients == 0),
    );
    if drained.await.is_err() {
        tracing::warn!("clients still connected after the shutdown grace period");
    }
    if let Ok(Err(error)) = signals.await {
        tracing::warn!(%error, "signal handling was unavailable");
    }
    remove_socket(&socket)?;
    tracing::info!("stopped");
    served.map_err(RunError::from)
}

fn bind(socket: &Path) -> Result<UnixListener, RunError> {
    if socket.as_os_str().len() > MAX_SOCKET_PATH_BYTES {
        return Err(RunError::SocketPathTooLong(socket.display().to_string()));
    }
    // The instance lock is held, so any socket file left here belongs to a daemon that died.
    remove_socket(socket)?;
    let listener = UnixListener::bind(socket)?;
    fs::set_permissions(socket, Permissions::from_mode(SOCKET_MODE))?;
    Ok(listener)
}

fn remove_socket(socket: &Path) -> io::Result<()> {
    match fs::remove_file(socket) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}
