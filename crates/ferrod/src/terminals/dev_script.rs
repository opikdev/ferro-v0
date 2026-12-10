//! Which command starts a project's dev server.

use std::path::Path;

use serde::Deserialize;

/// Scripts that start a dev server, best first.
const DEV_SCRIPTS: [&str; 2] = ["dev", "start"];

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PackageJson {
    #[serde(default)]
    scripts: std::collections::HashMap<String, String>,
    package_manager: Option<String>,
}

/// The command that runs the worktree's dev script, such as `pnpm dev`, if it has one.
pub(crate) fn dev_command(worktree: &Path) -> Option<String> {
    let manifest = std::fs::read_to_string(worktree.join("package.json")).ok()?;
    let package: PackageJson = serde_json::from_str(&manifest).ok()?;
    let script = DEV_SCRIPTS
        .into_iter()
        .find(|script| package.scripts.contains_key(*script))?;
    let manager = package
        .package_manager
        .as_deref()
        .and_then(|declared| declared.split('@').next())
        .map_or_else(|| manager_from_lockfile(worktree).to_owned(), str::to_owned);
    Some(match manager.as_str() {
        "npm" | "bun" => format!("{manager} run {script}"),
        _ => format!("{manager} {script}"),
    })
}

fn manager_from_lockfile(worktree: &Path) -> &'static str {
    [
        ("pnpm-lock.yaml", "pnpm"),
        ("yarn.lock", "yarn"),
        ("bun.lock", "bun"),
        ("bun.lockb", "bun"),
    ]
    .into_iter()
    .find(|(lockfile, _)| worktree.join(lockfile).exists())
    .map_or("npm", |(_, manager)| manager)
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
