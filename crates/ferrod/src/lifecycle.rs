use std::time::Duration;

use tokio::signal::unix::{SignalKind, signal};
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

/// Stops the daemon once no client has been connected for `timeout`.
pub(crate) async fn exit_when_idle(
    mut clients: watch::Receiver<usize>,
    timeout: Duration,
    shutdown: CancellationToken,
) {
    loop {
        tokio::select! {
            () = shutdown.cancelled() => return,
            idle = clients.wait_for(|&count| count == 0) => if idle.is_err() { return },
        }
        tokio::select! {
            () = shutdown.cancelled() => return,
            () = tokio::time::sleep(timeout) => {
                tracing::info!(?timeout, "idle, shutting down");
                shutdown.cancel();
                return;
            }
            busy = clients.wait_for(|&count| count > 0) => if busy.is_err() { return },
        }
    }
}

/// Turns SIGINT and SIGTERM into a clean shutdown.
pub(crate) async fn exit_on_signal(shutdown: CancellationToken) -> std::io::Result<()> {
    let mut interrupt = signal(SignalKind::interrupt())?;
    let mut terminate = signal(SignalKind::terminate())?;
    tokio::select! {
        () = shutdown.cancelled() => return Ok(()),
        _ = interrupt.recv() => tracing::info!("interrupted, shutting down"),
        _ = terminate.recv() => tracing::info!("terminated, shutting down"),
    }
    shutdown.cancel();
    Ok(())
}
