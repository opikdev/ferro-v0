//! A project's `.ferro/project.toml`: how its worktrees are set up, started and checked. It's
//! shared with the team through the repository, so Ferro edits it in place, comments kept.

use std::path::{Component, Path};

use ferro_protocol::{CheckCommand, DEFAULT_FIX_ROUNDS, MAX_FIX_ROUNDS, ProjectConfig};
use serde::Deserialize;
use toml_edit::{ArrayOfTables, DocumentMut, Item, Table, value};

/// Where a project keeps it, from its folder.
pub(crate) const PROJECT_FILE: &str = ".ferro/project.toml";
const SETUP: &str = "setup";
const COPY: &str = "copy";
const DEV: &str = "dev";
const CHECKS: &str = "checks";
const FIX_ROUNDS: &str = "fix_rounds";

#[derive(Debug, thiserror::Error)]
pub(crate) enum ConfigError {
    #[error("{PROJECT_FILE} isn't valid TOML: {0}")]
    Parse(String),
    #[error("{0}")]
    Invalid(String),
    #[error("couldn't write {PROJECT_FILE}: {0}")]
    Write(#[from] std::io::Error),
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct FileCheck {
    name: String,
    run: String,
}

#[derive(Default, Deserialize)]
struct File {
    setup: Option<String>,
    #[serde(default)]
    copy: Vec<String>,
    dev: Option<String>,
    checks: Option<Vec<FileCheck>>,
    fix_rounds: Option<u8>,
}

/// What the project's file says; the defaults when it has none.
pub(crate) fn read(root: &Path) -> Result<ProjectConfig, ConfigError> {
    let text = match std::fs::read_to_string(root.join(PROJECT_FILE)) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(error) => return Err(ConfigError::Parse(error.to_string())),
    };
    let file: File =
        toml::from_str(&text).map_err(|error| ConfigError::Parse(error.to_string()))?;
    Ok(ProjectConfig {
        setup: file.setup.filter(|text| !text.trim().is_empty()),
        copy: file.copy,
        dev: file.dev.filter(|text| !text.trim().is_empty()),
        checks: file.checks.map(|checks| {
            checks
                .into_iter()
                .map(|check| CheckCommand {
                    name: check.name,
                    run: check.run,
                })
                .collect()
        }),
        fix_rounds: file
            .fix_rounds
            .map_or(DEFAULT_FIX_ROUNDS, |rounds| rounds.clamp(1, MAX_FIX_ROUNDS)),
    })
}

/// What the project's file says, or the defaults when it can't be read, which is logged.
pub(crate) fn config(root: &Path) -> ProjectConfig {
    read(root).unwrap_or_else(|error| {
        tracing::warn!(%error, "using the default project config");
        ProjectConfig::default()
    })
}

/// Whether Ferro may run the commands a project's file names. They run code the user didn't
/// write, so only once the user trusts the project's setup, as for its hooks.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum OwnCommands {
    Run,
    Skip,
}

/// What the project's file says, without the commands Ferro may not run yet: then setup
/// doesn't run, and the dev server and checks are what the build files suggest.
pub(crate) fn runnable(root: &Path, own: OwnCommands) -> ProjectConfig {
    let config = config(root);
    match own {
        OwnCommands::Run => config,
        OwnCommands::Skip => ProjectConfig {
            setup: None,
            dev: None,
            checks: None,
            ..config
        },
    }
}

/// Trims what the user typed, and says what's wrong with it before anything is written.
pub(crate) fn tidy(config: ProjectConfig) -> Result<ProjectConfig, ConfigError> {
    let invalid = |text: &str| Err(ConfigError::Invalid(text.to_owned()));
    if !(1..=MAX_FIX_ROUNDS).contains(&config.fix_rounds) {
        return invalid(&format!("Fix rounds go from 1 to {MAX_FIX_ROUNDS}."));
    }
    let copy: Vec<String> = config
        .copy
        .iter()
        .map(|path| path.trim().to_owned())
        .filter(|path| !path.is_empty())
        .collect();
    if let Some(outside) = copy.iter().find(|path| !inside(path)) {
        return invalid(&format!(
            "{outside} isn't inside the project. Name files from its folder, such as .env."
        ));
    }
    let checks = match config.checks {
        None => None,
        Some(checks) => {
            let checks: Vec<CheckCommand> = checks
                .into_iter()
                .map(|check| CheckCommand {
                    name: check.name.trim().to_owned(),
                    run: check.run.trim().to_owned(),
                })
                .collect();
            if checks
                .iter()
                .any(|check| check.name.is_empty() || check.run.is_empty())
            {
                return invalid("Each check needs a name and a command.");
            }
            if let Some(twice) = checks
                .iter()
                .enumerate()
                .find(|(at, check)| checks[..*at].iter().any(|each| each.name == check.name))
            {
                return invalid(&format!("There's already a check named {}.", twice.1.name));
            }
            Some(checks)
        }
    };
    let text = |text: Option<String>| {
        text.map(|text| text.trim().to_owned())
            .filter(|text| !text.is_empty())
    };
    Ok(ProjectConfig {
        setup: text(config.setup),
        copy,
        dev: text(config.dev),
        checks,
        fix_rounds: config.fix_rounds,
    })
}

/// A path from the project's folder that stays inside it.
fn inside(path: &str) -> bool {
    Path::new(path)
        .components()
        .all(|component| matches!(component, Component::Normal(_) | Component::CurDir))
}

/// Writes what changed into the project's file, leaving the rest of it, comments included, as
/// it was.
pub(crate) fn write(root: &Path, config: &ProjectConfig) -> Result<(), ConfigError> {
    let path = root.join(PROJECT_FILE);
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(error) => return Err(ConfigError::Write(error)),
    };
    let before = read(root)?;
    let mut document: DocumentMut = text
        .parse()
        .map_err(|error: toml_edit::TomlError| ConfigError::Parse(error.to_string()))?;
    if before.setup != config.setup {
        set_text(&mut document, SETUP, config.setup.as_deref());
    }
    if before.copy != config.copy {
        if config.copy.is_empty() {
            document.remove(COPY);
        } else {
            document[COPY] = value(config.copy.iter().collect::<toml_edit::Array>());
        }
    }
    if before.dev != config.dev {
        set_text(&mut document, DEV, config.dev.as_deref());
    }
    if before.checks != config.checks {
        match &config.checks {
            None => {
                document.remove(CHECKS);
            }
            Some(checks) => document[CHECKS] = Item::ArrayOfTables(check_tables(checks)),
        }
    }
    if before.fix_rounds != config.fix_rounds {
        document[FIX_ROUNDS] = value(i64::from(config.fix_rounds));
    }
    let folder = path.parent().unwrap_or(root);
    std::fs::create_dir_all(folder)?;
    // A half-written file would break every thread in the project, so it's swapped in whole.
    let temporary = folder.join(".project.toml.new");
    std::fs::write(&temporary, document.to_string())?;
    std::fs::rename(&temporary, &path)?;
    Ok(())
}

fn set_text(document: &mut DocumentMut, key: &str, text: Option<&str>) {
    match text {
        Some(text) => document[key] = value(text),
        None => {
            document.remove(key);
        }
    }
}

fn check_tables(checks: &[CheckCommand]) -> ArrayOfTables {
    let mut tables = ArrayOfTables::new();
    for check in checks {
        let mut table = Table::new();
        table["name"] = value(check.name.as_str());
        table["run"] = value(check.run.as_str());
        tables.push(table);
    }
    tables
}

/// Copies the files the project lists into a new worktree; one that isn't there is skipped.
pub(crate) fn copy_into(root: &Path, worktree: &Path, paths: &[String]) {
    for path in paths.iter().filter(|path| inside(path)) {
        let from = root.join(path);
        let to = worktree.join(path);
        // A link could point outside the project, so links aren't followed.
        let Ok(kind) = std::fs::symlink_metadata(&from).map(|meta| meta.file_type()) else {
            continue;
        };
        let copied = if kind.is_dir() {
            copy_folder(&from, &to)
        } else if kind.is_file() {
            to.parent()
                .map_or(Ok(()), std::fs::create_dir_all)
                .and_then(|()| std::fs::copy(&from, &to).map(|_| ()))
        } else {
            continue;
        };
        if let Err(error) = copied {
            tracing::warn!(%error, path, "couldn't copy a file into the worktree");
        }
    }
}

fn copy_folder(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        let kind = entry.file_type()?;
        if kind.is_dir() {
            copy_folder(&entry.path(), &target)?;
        } else if kind.is_file() {
            std::fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project(text: &str) -> tempfile::TempDir {
        let dir = tempfile::tempdir().expect("a temp dir");
        std::fs::create_dir_all(dir.path().join(".ferro")).expect("makes .ferro");
        std::fs::write(dir.path().join(PROJECT_FILE), text).expect("writes the file");
        dir
    }

    #[test]
    fn a_missing_file_reads_as_the_defaults() {
        let dir = tempfile::tempdir().expect("a temp dir");
        assert_eq!(read(dir.path()).expect("reads"), ProjectConfig::default());
    }

    #[test]
    fn an_edit_keeps_the_comments_and_keys_it_didnt_touch() {
        let dir = project(
            "# Shared with the team.\ndev = \"pnpm dev\" # the web app\nowner = \"sam\"\n\n[[checks]]\nname = \"test\"\nrun = \"pnpm test\"\n",
        );
        let mut config = read(dir.path()).expect("reads");
        config.setup = Some("pnpm install".to_owned());
        config.fix_rounds = 3;
        write(dir.path(), &config).expect("writes");

        let text = std::fs::read_to_string(dir.path().join(PROJECT_FILE)).expect("reads back");
        assert!(text.starts_with(
            "# Shared with the team.\ndev = \"pnpm dev\" # the web app\nowner = \"sam\"\n"
        ));
        assert!(text.contains("[[checks]]\nname = \"test\"\nrun = \"pnpm test\"\n"));
        let again = read(dir.path()).expect("reads again");
        assert_eq!(again.setup.as_deref(), Some("pnpm install"));
        assert_eq!(again.fix_rounds, 3);
        assert_eq!(again.dev.as_deref(), Some("pnpm dev"));
    }

    #[test]
    fn clearing_a_value_takes_its_key_out() {
        let dir = project("setup = \"make deps\"\ncopy = [\".env\"]\n");
        let mut config = read(dir.path()).expect("reads");
        config.setup = None;
        config.copy = Vec::new();
        config.checks = Some(vec![CheckCommand {
            name: "lint".to_owned(),
            run: "pnpm lint".to_owned(),
        }]);
        write(dir.path(), &config).expect("writes");

        let text = std::fs::read_to_string(dir.path().join(PROJECT_FILE)).expect("reads back");
        assert!(!text.contains("setup"));
        assert!(!text.contains("copy"));
        assert_eq!(read(dir.path()).expect("reads").checks, config.checks);
    }

    #[test]
    fn untrusted_commands_are_left_out_and_the_rest_kept() {
        let dir = project("setup = \"make deps\"\ndev = \"make run\"\nfix_rounds = 3\n");
        let kept = runnable(dir.path(), OwnCommands::Skip);
        assert_eq!((kept.setup, kept.dev, kept.checks), (None, None, None));
        assert_eq!(kept.fix_rounds, 3);
        assert_eq!(
            runnable(dir.path(), OwnCommands::Run).setup.as_deref(),
            Some("make deps")
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_link_out_of_the_project_isnt_copied() {
        let outside = tempfile::tempdir().expect("a temporary folder");
        std::fs::write(outside.path().join("id_rsa"), "secret").expect("written");
        let root = project("");
        std::os::unix::fs::symlink(outside.path().join("id_rsa"), root.path().join(".env"))
            .expect("linked");
        std::fs::create_dir(root.path().join("config")).expect("made");
        std::fs::write(root.path().join("config/local.json"), "{}").expect("written");
        std::os::unix::fs::symlink(outside.path(), root.path().join("config/home"))
            .expect("linked");
        let worktree = tempfile::tempdir().expect("a temporary folder");

        copy_into(
            root.path(),
            worktree.path(),
            &[".env".to_owned(), "config".to_owned()],
        );

        assert!(!worktree.path().join(".env").exists());
        assert!(worktree.path().join("config/local.json").exists());
        assert!(!worktree.path().join("config/home").exists());
    }

    #[test]
    fn what_cant_work_is_refused_before_anything_is_written() {
        let bad_rounds = ProjectConfig {
            fix_rounds: 9,
            ..ProjectConfig::default()
        };
        assert_eq!(
            tidy(bad_rounds).expect_err("refused").to_string(),
            "Fix rounds go from 1 to 5."
        );
        let outside = ProjectConfig {
            copy: vec!["../secrets".to_owned()],
            ..ProjectConfig::default()
        };
        assert!(tidy(outside).is_err());
        let twice = ProjectConfig {
            checks: Some(vec![
                CheckCommand {
                    name: "test".to_owned(),
                    run: "a".to_owned(),
                },
                CheckCommand {
                    name: "test".to_owned(),
                    run: "b".to_owned(),
                },
            ]),
            ..ProjectConfig::default()
        };
        assert_eq!(
            tidy(twice).expect_err("refused").to_string(),
            "There's already a check named test."
        );
        let blank = ProjectConfig {
            setup: Some("   ".to_owned()),
            copy: vec![" .env ".to_owned(), String::new()],
            ..ProjectConfig::default()
        };
        let tidied = tidy(blank).expect("accepted");
        assert_eq!(tidied.setup, None);
        assert_eq!(tidied.copy, vec![".env".to_owned()]);
    }

    #[test]
    fn listed_files_are_copied_into_a_worktree() {
        let root = tempfile::tempdir().expect("a temp dir");
        let worktree = tempfile::tempdir().expect("a temp dir");
        std::fs::write(root.path().join(".env"), "KEY=1").expect("writes .env");
        std::fs::create_dir_all(root.path().join("certs/dev")).expect("makes a folder");
        std::fs::write(root.path().join("certs/dev/local.pem"), "pem").expect("writes a cert");
        copy_into(
            root.path(),
            worktree.path(),
            &[
                ".env".to_owned(),
                "certs".to_owned(),
                "missing.txt".to_owned(),
            ],
        );
        assert_eq!(
            std::fs::read_to_string(worktree.path().join(".env")).expect("copied"),
            "KEY=1"
        );
        assert!(worktree.path().join("certs/dev/local.pem").is_file());
        assert!(!worktree.path().join("missing.txt").exists());
    }
}
