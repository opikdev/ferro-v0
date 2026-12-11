//! The project's checks: which commands decide that a change works, and running them.

use std::path::Path;
use std::process::Stdio;
use std::time::{Duration, Instant};

use ferro_protocol::{CheckCommand, CheckResult};
use tokio::io::AsyncReadExt as _;
use tokio::process::Command;

use crate::ansi::strip_escapes;
use crate::package_json::PackageJson;
use crate::project_config::{self, OwnCommands};
/// A check that runs longer is stopped and counts as failed.
const CHECK_TIMEOUT: Duration = Duration::from_mins(15);
/// Lines of a failed check's output kept, from its end, where the errors usually are.
const OUTPUT_LINES: usize = 120;
const OUTPUT_BYTES: usize = 12 * 1024;
/// `package.json` scripts that check a change, in the order they're cheapest to fail.
const NODE_CHECKS: [&str; 3] = ["typecheck", "lint", "test"];
/// A script that runs every check at once, which then stands in for them.
const NODE_ALL_CHECKS: &str = "check";
/// What `npm init` puts in `test`, which fails without testing anything.
const NPM_PLACEHOLDER_TEST: &str = "no test specified";
const FALLBACK_SHELL: &str = "/bin/zsh";
const READ_CHUNK: usize = 8 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Check {
    pub(crate) name: String,
    pub(crate) command: String,
}

impl From<CheckCommand> for Check {
    fn from(CheckCommand { name, run }: CheckCommand) -> Self {
        Self { name, command: run }
    }
}

impl From<Check> for CheckCommand {
    fn from(Check { name, command }: Check) -> Self {
        Self { name, run: command }
    }
}

/// The project's own list when its folder's config keeps one Ferro may run, otherwise what the
/// worktree's build files suggest.
pub(crate) fn for_project(root: &Path, worktree: &Path, own: OwnCommands) -> Vec<Check> {
    match project_config::runnable(root, own).checks {
        Some(checks) => checks.into_iter().map(Check::from).collect(),
        None => suggested(worktree),
    }
}

/// What the build files in `folder` suggest: package.json scripts, cargo, go or make.
pub(crate) fn suggested(worktree: &Path) -> Vec<Check> {
    let check = |name: &str, command: String| Check {
        name: name.to_owned(),
        command,
    };
    let mut checks = Vec::new();
    if let Some(package) = PackageJson::read(worktree) {
        if package.script(NODE_ALL_CHECKS).is_some() {
            checks.push(check(NODE_ALL_CHECKS, package.run(NODE_ALL_CHECKS)));
        } else {
            for name in NODE_CHECKS {
                if package
                    .script(name)
                    .is_some_and(|script| !script.contains(NPM_PLACEHOLDER_TEST))
                {
                    checks.push(check(name, package.run(name)));
                }
            }
        }
    }
    if worktree.join("Cargo.toml").exists() {
        checks.push(check("test", "cargo test".to_owned()));
    }
    if worktree.join("go.mod").exists() {
        checks.push(check("vet", "go vet ./...".to_owned()));
        checks.push(check("test", "go test ./...".to_owned()));
    }
    if checks.is_empty()
        && std::fs::read_to_string(worktree.join("Makefile"))
            .is_ok_and(|makefile| makefile.lines().any(|line| line.starts_with("test:")))
    {
        checks.push(check("test", "make test".to_owned()));
    }
    checks
}

/// Runs one check in the worktree, through the user's login shell so it finds their tools.
pub(crate) async fn run(worktree: &Path, check: &Check) -> CheckResult {
    run_watched(worktree, check, |_| {}).await
}

/// `run`, telling `on_line` each line the command finishes printing, without colour codes.
pub(crate) async fn run_watched(
    worktree: &Path,
    check: &Check,
    mut on_line: impl FnMut(&str),
) -> CheckResult {
    let started = Instant::now();
    let (passed, output) = match execute(worktree, &check.command, &mut on_line).await {
        Ok(outcome) => outcome,
        Err(error) => (false, format!("Couldn't run it: {error}")),
    };
    CheckResult {
        name: check.name.clone(),
        command: check.command.clone(),
        passed,
        duration_ms: u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX),
        output: if passed { String::new() } else { tail(&output) },
    }
}

async fn execute(
    worktree: &Path,
    command: &str,
    on_line: &mut impl FnMut(&str),
) -> std::io::Result<(bool, String)> {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| FALLBACK_SHELL.to_owned());
    let mut child = Command::new(shell)
        // One stream, so errors stay next to what led to them.
        .args(["-lc", &format!("exec 2>&1\n{command}")])
        .current_dir(worktree)
        .env("PATH", ferro_agents::user_path())
        // Test runners such as Vitest and Jest watch for changes unless told they run in CI.
        .env("CI", "1")
        .env("NO_COLOR", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .process_group(0)
        .kill_on_drop(true)
        .spawn()?;
    let mut stdout = child.stdout.take().expect("stdout is piped");
    let mut output = Vec::new();
    let finished = tokio::time::timeout(CHECK_TIMEOUT, async {
        let mut chunk = [0; READ_CHUNK];
        loop {
            let read = stdout.read(&mut chunk).await?;
            if read == 0 {
                break;
            }
            let from = output.len();
            output.extend_from_slice(&chunk[..read]);
            if let Some(line) = last_line(&output[..], from) {
                on_line(&line);
            }
        }
        child.wait().await
    })
    .await;
    let text = String::from_utf8_lossy(&output).into_owned();
    if let Ok(status) = finished {
        return Ok((status?.success(), text));
    }
    if let Some(pid) = child.id().and_then(|pid| i32::try_from(pid).ok()) {
        // The check may have started others; they go with it.
        let _ = nix::sys::signal::killpg(
            nix::unistd::Pid::from_raw(pid),
            nix::sys::signal::Signal::SIGKILL,
        );
    }
    let minutes = CHECK_TIMEOUT.as_secs() / 60;
    Ok((false, format!("{text}\nStopped after {minutes} minutes.")))
}

/// The last line that ended within `output[from..]`: the newest a watcher hasn't seen. A
/// progress bar redraws its line after `\r`, so only what follows the last one counts.
fn last_line(output: &[u8], from: usize) -> Option<String> {
    let end = output[from..]
        .iter()
        .rposition(|byte| matches!(byte, b'\n' | b'\r'))
        .map(|at| from + at)?;
    let start = output[..end]
        .iter()
        .rposition(|byte| matches!(byte, b'\n' | b'\r'))
        .map_or(0, |at| at + 1);
    let line = strip_escapes(&String::from_utf8_lossy(&output[start..end]));
    let line = line.trim();
    (!line.is_empty()).then(|| line.to_owned())
}

/// The end of a check's output, where its errors are, without colour codes.
fn tail(output: &str) -> String {
    let plain = strip_escapes(output);
    let lines: Vec<&str> = plain.trim_end().lines().collect();
    let kept = lines[lines.len().saturating_sub(OUTPUT_LINES)..].join("\n");
    if kept.len() <= OUTPUT_BYTES {
        return kept;
    }
    let mut start = kept.len() - OUTPUT_BYTES;
    while !kept.is_char_boundary(start) {
        start += 1;
    }
    kept[start..].to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project_config::PROJECT_FILE;

    fn project(files: &[(&str, &str)]) -> tempfile::TempDir {
        let dir = tempfile::tempdir().expect("a temp dir");
        for (name, text) in files {
            let path = dir.path().join(name);
            std::fs::create_dir_all(path.parent().expect("a parent")).expect("folders");
            std::fs::write(path, text).expect("writes a project file");
        }
        dir
    }

    #[test]
    fn the_last_finished_line_is_the_newest_and_a_redraw_replaces_it() {
        let output = b"one\ntwo\nthr";
        assert_eq!(last_line(output, 0).as_deref(), Some("two"));
        assert_eq!(last_line(output, 8), None, "nothing ended since");
        assert_eq!(last_line(b"10%\r55%\r", 0).as_deref(), Some("55%"));
        assert_eq!(last_line(b"done\n\n", 0), None, "a blank line says nothing");
    }

    #[tokio::test]
    async fn a_watcher_sees_each_line_as_it_is_printed() {
        let dir = project(&[]);
        let check = Check {
            name: "setup".into(),
            command: "echo installing; echo linking".into(),
        };
        let mut seen = Vec::new();
        let result = run_watched(dir.path(), &check, |line| seen.push(line.to_owned())).await;
        assert!(result.passed);
        assert_eq!(seen.last().map(String::as_str), Some("linking"));
    }

    fn names(checks: &[Check]) -> Vec<String> {
        checks
            .iter()
            .map(|check| format!("{}: {}", check.name, check.command))
            .collect()
    }

    #[test]
    fn a_project_file_names_its_own_checks() {
        let dir = project(&[
            (
                PROJECT_FILE,
                "[[checks]]\nname = \"unit\"\nrun = \"just test\"\n",
            ),
            ("package.json", r#"{"scripts":{"test":"vitest"}}"#),
        ]);
        assert_eq!(
            names(&for_project(dir.path(), dir.path(), OwnCommands::Run)),
            ["unit: just test"]
        );
        assert_eq!(
            names(&for_project(dir.path(), dir.path(), OwnCommands::Skip)),
            ["test: npm run test"]
        );
    }

    #[test]
    fn finds_checks_from_build_files() {
        let node = project(&[
            (
                "package.json",
                r#"{"scripts":{"test":"vitest","lint":"oxlint","dev":"vite"}}"#,
            ),
            ("pnpm-lock.yaml", ""),
        ]);
        assert_eq!(
            names(&suggested(node.path())),
            ["lint: pnpm lint", "test: pnpm test"]
        );

        let all_in_one = project(&[(
            "package.json",
            r#"{"scripts":{"check":"pnpm lint && pnpm test","test":"vitest"}}"#,
        )]);
        assert_eq!(
            names(&suggested(all_in_one.path())),
            ["check: npm run check"]
        );

        let placeholder = project(&[(
            "package.json",
            r#"{"scripts":{"test":"echo \"Error: no test specified\" && exit 1"}}"#,
        )]);
        assert_eq!(names(&suggested(placeholder.path())), Vec::<String>::new());

        let rust = project(&[("Cargo.toml", "[package]\n")]);
        assert_eq!(names(&suggested(rust.path())), ["test: cargo test"]);

        let make = project(&[("Makefile", "build:\n\tcc x.c\ntest:\n\t./run\n")]);
        assert_eq!(names(&suggested(make.path())), ["test: make test"]);
    }

    #[tokio::test]
    async fn a_check_passes_on_exit_zero_and_keeps_the_end_of_a_failure() {
        let dir = project(&[]);
        let pass = Check {
            name: "ok".into(),
            command: "echo fine".into(),
        };
        let result = run(dir.path(), &pass).await;
        assert!(result.passed);
        assert_eq!(result.output, "");

        let fail = Check {
            name: "bad".into(),
            command: "seq 1 500; echo 'broken' >&2; exit 3".into(),
        };
        let result = run(dir.path(), &fail).await;
        assert!(!result.passed);
        assert!(result.output.ends_with("500\nbroken"), "{}", result.output);
        assert_eq!(result.output.lines().count(), OUTPUT_LINES);
    }
}
