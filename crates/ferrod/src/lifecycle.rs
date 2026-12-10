use std::sync::Arc;
use std::time::Duration;

use tokio::signal::unix::{SignalKind, signal};
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

/// What keeps the daemon running.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) struct Activity {
    pub(crate) clients: usize,
    /// Agent turns in progress, which carry on with no client watching.
    pub(crate) turns: usize,
}

impl Activity {
    fn idle(self) -> bool {
        self.clients == 0 && self.turns == 0
    }

    fn count(&mut self, counter: Counter) -> &mut usize {
        match counter {
            Counter::Clients => &mut self.clients,
            Counter::Turns => &mut self.turns,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Counter {
    Clients,
    Turns,
}

/// Counts toward `Activity` until dropped.
#[derive(Debug)]
pub(crate) struct Hold {
    activity: Arc<watch::Sender<Activity>>,
    counter: Counter,
}

impl Hold {
    pub(crate) fn new(activity: &Arc<watch::Sender<Activity>>, counter: Counter) -> Self {
        activity.send_modify(|activity| *activity.count(counter) += 1);
        Self {
            activity: Arc::clone(activity),
            counter,
        }
    }
}

impl Drop for Hold {
    fn drop(&mut self) {
        self.activity
            .send_modify(|activity| *activity.count(self.counter) -= 1);
    }
}

/// Stops the daemon once it has had no client and no running turn for `timeout`.
pub(crate) async fn exit_when_idle(
    mut activity: watch::Receiver<Activity>,
    timeout: Duration,
    shutdown: CancellationToken,
) {
    loop {
        tokio::select! {
            () = shutdown.cancelled() => return,
            idle = activity.wait_for(|activity| activity.idle()) => if idle.is_err() { return },
        }
        tokio::select! {
            () = shutdown.cancelled() => return,
            () = tokio::time::sleep(timeout) => {
                tracing::info!(?timeout, "idle, shutting down");
                shutdown.cancel();
                return;
            }
            busy = activity.wait_for(|activity| !activity.idle()) => if busy.is_err() { return },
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
