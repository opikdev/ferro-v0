use std::io;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use nix::sys::signal::{Signal, killpg};
use nix::unistd::Pid;
use serde_json::Value;
use tokio::io::AsyncWriteExt as _;
use tokio::process::{Child, ChildStderr, ChildStdin, ChildStdout, Command};
use tokio::sync::mpsc;

use crate::user_path;

/// An agent process in its own process group. Dropping it stops the agent and every command it
/// started.
pub(crate) struct Process {
    group: Pid,
    /// Set once the agent is reaped, after which its pid may belong to someone else.
    exited: Arc<AtomicBool>,
}

pub(crate) struct Pipes {
    pub stdin: ChildStdin,
    pub stdout: ChildStdout,
    pub stderr: ChildStderr,
}

impl Process {
    /// Starts `command` with the user's login `PATH` and piped stdio.
    pub(crate) async fn spawn(mut command: Command) -> io::Result<(Self, Pipes)> {
        let path = tokio::task::spawn_blocking(user_path)
            .await
            .map_err(io::Error::other)?;
        let mut child = command
            .env("PATH", path)
            .process_group(0)
            .kill_on_drop(true)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()?;
        let (Some(stdin), Some(stdout), Some(stderr), Some(group)) = (
            child.stdin.take(),
            child.stdout.take(),
            child.stderr.take(),
            child.id().and_then(|pid| i32::try_from(pid).ok()),
        ) else {
            unreachable!("every stream was piped and the child hasn't been waited on");
        };
        let group = Pid::from_raw(group);
        let exited = Arc::new(AtomicBool::new(false));
        tokio::spawn(supervise(child, group, Arc::clone(&exited)));
        Ok((
            Self { group, exited },
            Pipes {
                stdin,
                stdout,
                stderr,
            },
        ))
    }
}

impl Drop for Process {
    fn drop(&mut self) {
        // Here, not in the supervisor: a provider shutting down cancels tasks before they run.
        if !self.exited.load(Ordering::Acquire) {
            stop(self.group);
        }
    }
}

/// Once the agent exits, stops what it left running: those commands would hold its output open,
/// and no `Exited` would follow.
async fn supervise(mut child: Child, group: Pid, exited: Arc<AtomicBool>) {
    child.wait().await.ok();
    stop(group);
    exited.store(true, Ordering::Release);
}

fn stop(group: Pid) {
    // Fails only when the group has already gone.
    killpg(group, Signal::SIGKILL).ok();
}

/// Writes each message as a JSON line, in order, until the agent closes its input.
pub(crate) fn json_lines(mut stdin: ChildStdin) -> mpsc::UnboundedSender<Value> {
    let (input, mut outbox) = mpsc::unbounded_channel::<Value>();
    tokio::spawn(async move {
        while let Some(message) = outbox.recv().await {
            let line = format!("{message}\n");
            if stdin.write_all(line.as_bytes()).await.is_err() {
                break;
            }
        }
    });
    input
}

pub(crate) fn lock<T>(shared: &Mutex<T>) -> MutexGuard<'_, T> {
    shared.lock().expect("lock poisoned")
}
