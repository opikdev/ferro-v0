//! A JavaScript project's `package.json`: its scripts and the package manager that runs them.

use std::collections::HashMap;
use std::path::Path;

use serde::Deserialize;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    #[serde(default)]
    scripts: HashMap<String, String>,
    package_manager: Option<String>,
}

/// The worktree's `package.json`, if it has one that parses.
pub(crate) struct PackageJson {
    scripts: HashMap<String, String>,
    manager: String,
}

impl PackageJson {
    pub(crate) fn read(worktree: &Path) -> Option<Self> {
        let text = std::fs::read_to_string(worktree.join("package.json")).ok()?;
        let manifest: Manifest = serde_json::from_str(&text).ok()?;
        let manager = manifest
            .package_manager
            .as_deref()
            .and_then(|declared| declared.split('@').next())
            .map_or_else(|| manager_from_lockfile(worktree).to_owned(), str::to_owned);
        Some(Self {
            scripts: manifest.scripts,
            manager,
        })
    }

    pub(crate) fn script(&self, name: &str) -> Option<&str> {
        self.scripts.get(name).map(String::as_str)
    }

    /// How the user would run `script`, such as `pnpm dev` or `npm run dev`.
    pub(crate) fn run(&self, script: &str) -> String {
        match self.manager.as_str() {
            "npm" | "bun" => format!("{} run {script}", self.manager),
            manager => format!("{manager} {script}"),
        }
    }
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
