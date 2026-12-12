use std::env;
use std::ffi::{OsStr, OsString};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::OnceLock;

/// Under the home folder, where the official installers of Claude Code, Codex and Antigravity
/// put their programs.
const INSTALLERS_BIN: &str = ".local/bin";

/// The user's login-shell `PATH`. Apps opened from the Finder or Dock get a minimal one, without
/// Homebrew or `~/.local/bin`, so agents and the tools they run would otherwise go missing. The
/// first call runs the shell, so make it off the async provider.
pub fn user_path() -> &'static OsString {
    static PATH: OnceLock<OsString> = OnceLock::new();
    PATH.get_or_init(|| {
        let inherited = env::var_os("PATH").unwrap_or_default();
        let shell = env::var_os("SHELL").unwrap_or_else(|| "/bin/zsh".into());
        // Interactive shells may print greetings, so the value sits between markers.
        let login = Command::new(shell)
            .args(["-ilc", "printf '<ferro-path>%s</ferro-path>' \"$PATH\""])
            .output()
            .ok()
            .and_then(|output| {
                let stdout = String::from_utf8_lossy(&output.stdout);
                let (_, rest) = stdout.split_once("<ferro-path>")?;
                let (path, _) = rest.split_once("</ferro-path>")?;
                (!path.is_empty()).then(|| OsString::from(path))
            });
        let mut joined = match login {
            Some(login) => {
                let mut joined = login;
                joined.push(":");
                joined.push(inherited);
                joined
            }
            None => inherited,
        };
        // Where the agent CLIs' own installers put them, which a new Mac's PATH may lack.
        if let Some(home) = env::home_dir() {
            joined.push(":");
            joined.push(home.join(INSTALLERS_BIN));
        }
        joined
    })
}

/// Finds an executable on the user's `PATH`.
#[must_use]
pub fn find(binary: &str) -> Option<PathBuf> {
    env::split_paths(user_path())
        .map(|dir| dir.join(binary))
        .find(|candidate| is_executable(candidate))
}

/// Every copy of an executable on the user's `PATH`, in its order, each once however many
/// links lead to it.
#[must_use]
pub fn find_all(binary: &str) -> Vec<PathBuf> {
    copies_in(user_path(), binary)
}

fn copies_in(path: &OsStr, binary: &str) -> Vec<PathBuf> {
    let mut seen = Vec::new();
    let mut found = Vec::new();
    for candidate in env::split_paths(path).map(|dir| dir.join(binary)) {
        if !is_executable(&candidate) {
            continue;
        }
        let real = candidate
            .canonicalize()
            .unwrap_or_else(|_| candidate.clone());
        if !seen.contains(&real) {
            seen.push(real);
            found.push(candidate);
        }
    }
    found
}

fn is_executable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt as _;
    path.metadata()
        .is_ok_and(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::os::unix::fs::{PermissionsExt as _, symlink};

    use super::*;

    #[test]
    fn finds_each_copy_once_in_path_order() {
        let dir = tempfile::tempdir().expect("a folder");
        let [native, linked, npm, empty] = ["native", "linked", "npm", "empty"].map(|name| {
            let folder = dir.path().join(name);
            fs::create_dir(&folder).expect("a folder");
            folder
        });
        for folder in [&native, &npm] {
            let program = folder.join("claude");
            fs::write(&program, "#!/bin/sh\n").expect("a program");
            fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).expect("runnable");
        }
        symlink(native.join("claude"), linked.join("claude")).expect("a link");
        let path = env::join_paths([&empty, &linked, &npm, &native]).expect("a PATH");

        assert_eq!(
            copies_in(&path, "claude"),
            [linked.join("claude"), npm.join("claude")]
        );
    }
}
