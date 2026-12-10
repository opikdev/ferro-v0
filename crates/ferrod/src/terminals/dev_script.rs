//! Which command starts a project's dev server.

use std::path::Path;

use crate::package_json::PackageJson;

/// Scripts that start a dev server, best first.
const DEV_SCRIPTS: [&str; 2] = ["dev", "start"];

/// The command that runs the worktree's dev script, such as `pnpm dev`, if it has one.
pub(crate) fn dev_command(worktree: &Path) -> Option<String> {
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
            std::fs::write(dir.path().join(name), text).expect("writes a project file");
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
    fn finds_nothing_without_a_dev_script() {
        assert_eq!(dev_command(project(&[]).path()), None);
        let no_scripts = project(&[("package.json", r#"{"scripts":{"test":"vitest"}}"#)]);
        assert_eq!(dev_command(no_scripts.path()), None);
    }
}
