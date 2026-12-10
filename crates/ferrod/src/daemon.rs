use std::future::ready;

use ferro_protocol::{Handler, PROTOCOL_VERSION, RpcError, VersionInfo};
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

/// The state every connection shares, and the RPC handler.
#[derive(Debug)]
pub(crate) struct Daemon {
    pub(crate) shutdown: CancellationToken,
    clients: watch::Sender<usize>,
}

impl Daemon {
    pub(crate) fn new(shutdown: CancellationToken) -> Self {
        Self {
            shutdown,
            clients: watch::Sender::new(0),
        }
    }

    pub(crate) fn clients(&self) -> watch::Receiver<usize> {
        self.clients.subscribe()
    }

    /// Counts a client as connected until the returned guard drops.
    pub(crate) fn connect(&self) -> ClientGuard<'_> {
        self.clients.send_modify(|count| *count += 1);
        ClientGuard(&self.clients)
    }
}

pub(crate) struct ClientGuard<'a>(&'a watch::Sender<usize>);

impl Drop for ClientGuard<'_> {
    fn drop(&mut self) {
        self.0.send_modify(|count| *count -= 1);
    }
}

impl Handler for Daemon {
    fn daemon_version(&self, (): ()) -> impl Future<Output = Result<VersionInfo, RpcError>> {
        ready(Ok(VersionInfo {
            version: env!("CARGO_PKG_VERSION").to_owned(),
            protocol: PROTOCOL_VERSION,
            pid: std::process::id(),
        }))
    }

    fn daemon_shutdown(&self, (): ()) -> impl Future<Output = Result<(), RpcError>> {
        tracing::info!("shutdown requested");
        self.shutdown.cancel();
        ready(Ok(()))
    }
}
