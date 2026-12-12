use std::env;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::OnceLock;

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
        match login {
            Some(login) => {
                let mut joined = login;
                joined.push(":");
                joined.push(inherited);
                joined
            }
            None => inherited,
        }
    })
}

/// Finds an executable on the user's `PATH`.
#[must_use]
pub fn find(binary: &str) -> Option<PathBuf> {
    env::split_paths(user_path())
        .map(|dir| dir.join(binary))
        .find(|candidate| is_executable(candidate))
}

fn is_executable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt as _;
    path.metadata()
        .is_ok_and(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
}
