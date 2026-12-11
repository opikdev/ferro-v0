//! Which command starts a project's dev server.

use std::path::Path;

use crate::package_json::PackageJson;
use crate::project_config::{self, OwnCommands};

/// Scripts that start a dev server, best first.
const DEV_SCRIPTS: [&str; 2] = ["dev", "start"];

/// The command that starts the worktree's dev server: the project's own choice in its folder's
/// `.ferro/project.toml` when Ferro may run it, else what the worktree's build files suggest.
pub(crate) fn dev_command(root: &Path, worktree: &Path, own: OwnCommands) -> Option<String> {
    project_config::runnable(root, own)
        .dev
        .or_else(|| suggested(worktree))
}

/// The package.json dev script, such as `pnpm dev`.
pub(crate) fn suggested(worktree: &Path) -> Option<String> {
    let package = PackageJson::read(worktree)?;
    let script = DEV_SCRIPTS
        .into_iter()
        .find(|script| package.script(script).is_some())?;
    Some(package.run(script))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project_config::PROJECT_FILE;

    fn project(files: &[(&str, &str)]) -> tempfile::TempDir {
        let dir = tempfile::tempdir().expect("a temp dir");
        for (name, text) in files {
            let path = dir.path().join(name);
            std::fs::create_dir_all(path.parent().expect("a parent")).expect("makes the folder");
            std::fs::write(path, text).expect("writes a project file");
        }
        dir
    }

    #[test]
    fn runs_the_dev_script_with_the_project_package_manager() {
        let scripts = r#"{"scripts":{"dev":"vite","start":"node ."}}"#;
        let cases = [
            (vec![("package.json", scripts)], "npm run dev"),
            (
                vec![("package.json", scripts), ("pnpm-lock.yaml", "")],
                "pnpm dev",
            ),
            (
                vec![("package.json", scripts), ("bun.lock", "")],
                "bun run dev",
            ),
            (
                vec![(
                    "package.json",
                    r#"{"packageManager":"yarn@4.2.0","scripts":{"start":"next start"}}"#,
                )],
                "yarn start",
            ),
        ];
        for (files, command) in cases {
            let dir = project(&files);
            assert_eq!(
                dev_command(dir.path(), dir.path(), OwnCommands::Run).as_deref(),
                Some(command)
            );
        }
    }

    #[test]
    fn prefers_the_command_the_project_names() {
        let named = project(&[
            (PROJECT_FILE, "dev = \"cargo run -p web\""),
            ("package.json", r#"{"scripts":{"dev":"vite"}}"#),
        ]);
        assert_eq!(
            dev_command(named.path(), named.path(), OwnCommands::Run).as_deref(),
            Some("cargo run -p web")
        );
        // Until the user trusts the project's setup, its own command waits.
        assert_eq!(
            dev_command(named.path(), named.path(), OwnCommands::Skip).as_deref(),
            Some("npm run dev")
        );
        let checks_only = project(&[
            (
                PROJECT_FILE,
                "[[checks]]\nname = \"test\"\nrun = \"cargo test\"",
            ),
            ("package.json", r#"{"scripts":{"dev":"vite"}}"#),
        ]);
        assert_eq!(
            dev_command(checks_only.path(), checks_only.path(), OwnCommands::Run).as_deref(),
            Some("npm run dev")
        );
    }

    #[test]
    fn finds_nothing_without_a_dev_script() {
        let empty = project(&[]);
        assert_eq!(
            dev_command(empty.path(), empty.path(), OwnCommands::Run),
            None
        );
        let no_scripts = project(&[("package.json", r#"{"scripts":{"test":"vitest"}}"#)]);
        assert_eq!(
            dev_command(no_scripts.path(), no_scripts.path(), OwnCommands::Run),
            None
        );
    }
}
