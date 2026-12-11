//! Starting a terminal's program in a pseudo-terminal, and reading how it ended.

use std::net::TcpListener;
use std::path::{Path, PathBuf};

use ferro_protocol::TerminalSize;
use nix::unistd::Pid;
use portable_pty::{Child, CommandBuilder, ExitStatus, MasterPty, PtySize, native_pty_system};

use super::{TerminalError, dev_script};
use crate::project_config::OwnCommands;

const FALLBACK_SHELL: &str = "/bin/zsh";
/// What a shell reports for a command a signal killed: this plus the signal's number.
const SIGNAL_EXIT_BASE: i32 = 128;

/// The program's side of a terminal that the daemon keeps to talk to it.
pub(super) struct Process {
    pub(super) master: Box<dyn MasterPty + Send>,
    pub(super) writer: Box<dyn std::io::Write + Send>,
    /// The process group the program leads, so stopping it stops what it started too.
    pub(super) group: Option<Pid>,
}

/// What a terminal runs.
#[derive(Debug, Clone)]
pub(super) enum Program {
    /// The user's login shell.
    Shell,
    /// The project's dev script, told which port to use. `project` is the project's own folder,
    /// whose config names the command.
    DevServer {
        port: Option<u16>,
        project: PathBuf,
        own: OwnCommands,
    },
    /// A setup step's command.
    Setup(&'static str),
}

/// What a new program hands over once: its output and the handle to wait on.
pub(super) struct Launch {
    pub(super) reader: Box<dyn std::io::Read + Send>,
    pub(super) child: Box<dyn Child + Send + Sync>,
    /// What it runs, as the user would type it.
    pub(super) shown: String,
}

pub(super) fn spawn(
    cwd: &Path,
    program: &Program,
    size: TerminalSize,
) -> Result<(Process, Launch), TerminalError> {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| FALLBACK_SHELL.to_owned());
    let mut command = CommandBuilder::new(&shell);
    let shown = match program {
        Program::Shell => {
            command.arg("-l");
            Path::new(&shell)
                .file_name()
                .map_or_else(|| shell.clone(), |name| name.to_string_lossy().into_owned())
        }
        Program::DevServer { port, project, own } => {
            let dev =
                dev_script::dev_command(project, cwd, *own).ok_or(TerminalError::NoDevScript)?;
            // Through a login shell, so the PATH has the user's node and package manager.
            command.args(["-lc", &dev]);
            if let Some(port) = port {
                command.env("PORT", port.to_string());
            }
            dev
        }
        Program::Setup(setup) => {
            command.args(["-lc", setup]);
            // Sign-ins and installers write under the home the step runs in.
            command.env("HOME", cwd);
            (*setup).to_owned()
        }
    };
    command.cwd(cwd);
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
    let group = child
        .process_id()
        .and_then(|pid| i32::try_from(pid).ok())
        .map(Pid::from_raw);
    Ok((
        Process {
            master: pair.master,
            writer,
            group,
        },
        Launch {
            reader,
            child,
            shown,
        },
    ))
}

impl Process {
    /// Whether the shell has handed the terminal to a command, which then leads its own group.
    pub(super) fn busy(&self) -> bool {
        self.master
            .process_group_leader()
            .is_some_and(|leader| Some(Pid::from_raw(leader)) != self.group)
    }

    pub(super) fn size(&self) -> TerminalSize {
        self.master
            .get_size()
            .map_or(TerminalSize { cols: 80, rows: 24 }, |size| TerminalSize {
                cols: size.cols,
                rows: size.rows,
            })
    }
}

/// The code a shell would show for this ending: the exit code, or 128 plus a killing signal's.
pub(super) fn exit_code(status: &ExitStatus) -> Option<i32> {
    match status.signal() {
        // macOS names a signal like "Killed: 9"; the number is all a code needs.
        Some(signal) => signal
            .rsplit([':', ' '])
            .next()
            .and_then(|number| number.trim().parse::<i32>().ok())
            .map(|number| SIGNAL_EXIT_BASE + number),
        None => i32::try_from(status.exit_code()).ok(),
    }
}

/// A port no one listens on now, for a dev server that reads `PORT`.
pub(super) fn free_port() -> Option<u16> {
    let listener = TcpListener::bind(("127.0.0.1", 0)).ok()?;
    Some(listener.local_addr().ok()?.port())
}

pub(super) fn port_is_free(port: u16) -> bool {
    TcpListener::bind(("127.0.0.1", port)).is_ok()
}

pub(super) fn pty_size(size: TerminalSize) -> PtySize {
    PtySize {
        rows: size.rows,
        cols: size.cols,
        pixel_width: 0,
        pixel_height: 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_killed_program_ends_like_a_shell_says() {
        assert_eq!(exit_code(&ExitStatus::with_exit_code(3)), Some(3));
        let killed = ExitStatus::with_signal("Killed: 9");
        assert_eq!(exit_code(&killed), Some(137));
        assert_eq!(exit_code(&ExitStatus::with_signal("Hangup")), None);
    }
}
