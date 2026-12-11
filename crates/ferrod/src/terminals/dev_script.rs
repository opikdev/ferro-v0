//! Which command starts a project's dev server.

use std::path::Path;

use serde::Deserialize;

use crate::package_json::PackageJson;
use crate::stations::checks::PROJECT_FILE;

/// Scripts that start a dev server, best first.
const DEV_SCRIPTS: [&str; 2] = ["dev", "start"];

#[derive(Deserialize)]
struct ProjectFile {
    dev: Option<String>,
}

/// The command that starts the worktree's dev server: the project's own choice in
/// `.ferro/project.toml`, else its package.json dev script, such as `pnpm dev`.
pub(crate) fn dev_command(worktree: &Path) -> Option<String> {
    if let Ok(text) = std::fs::read_to_string(worktree.join(PROJECT_FILE)) {
        match toml::from_str::<ProjectFile>(&text) {
            Ok(ProjectFile { dev: Some(dev) }) if !dev.trim().is_empty() => return Some(dev),
            Ok(_) => {}
            Err(error) => tracing::warn!(%error, "couldn't read {PROJECT_FILE}"),
        }
    }
    let package = PackageJson::read(worktree)?;
    let script = DEV_SCRIPTS
        .into_iter()
        .find(|script| package.script(script).is_some())?;
    Some(package.run(script))
}

#[cfg(test)]
mod tests {
    use super::*;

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
            assert_eq!(
                dev_command(project(&files).path()).as_deref(),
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
            dev_command(named.path()).as_deref(),
            Some("cargo run -p web")
        );
        let checks_only = project(&[
            (
                PROJECT_FILE,
                "[[checks]]\nname = \"test\"\nrun = \"cargo test\"",
            ),
            ("package.json", r#"{"scripts":{"dev":"vite"}}"#),
        ]);
        assert_eq!(
            dev_command(checks_only.path()).as_deref(),
            Some("npm run dev")
        );
    }

    #[test]
    fn finds_nothing_without_a_dev_script() {
        assert_eq!(dev_command(project(&[]).path()), None);
        let no_scripts = project(&[("package.json", r#"{"scripts":{"test":"vitest"}}"#)]);
        assert_eq!(dev_command(no_scripts.path()), None);
    }
}
