//! Folders the user's agent CLIs have worked in, offered as projects on first run. Read-only:
//! only the folder each session started in and when the session last changed are read.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use ferro_protocol::ProjectSuggestion;

const DAY: Duration = Duration::from_hours(24);
/// Sessions older than this say little about what the user works on now.
const WINDOW: Duration = DAY.saturating_mul(90);
/// Sessions this recent count as current work.
const RECENT: Duration = DAY.saturating_mul(30);
/// Claude writes the folder a few lines in, after small header lines.
const CHUNK_BYTES: usize = 64 * 1024;
/// A session whose folder isn't in its first part is skipped rather than read whole.
const MAX_PREFIX_BYTES: usize = 1024 * 1024;
const CWD_KEY: &[u8] = b"\"cwd\":";
/// Codex files sessions by year, month and day.
const CODEX_DEPTH: usize = 4;
const CLAUDE_DEPTH: usize = 2;
const SESSION_EXTENSION: &str = "jsonl";

/// Where one folder's sessions stand.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub(crate) struct Use {
    /// Sessions in the last 90 days.
    pub sessions: u32,
    /// Sessions in the last 30 days.
    pub recent: u32,
    pub last: Option<SystemTime>,
}

impl Use {
    fn add(&mut self, other: Self) {
        self.sessions += other.sessions;
        self.recent += other.recent;
        self.last = self.last.max(other.last);
    }
}

/// Every folder a Claude Code or Codex session started in over the last 90 days, with how often.
pub(crate) fn session_folders(home: &Path, now: SystemTime) -> HashMap<PathBuf, Use> {
    let dir = |variable: &str, default: &str| {
        Some(
            std::env::var_os(variable)
                .filter(|value| !value.is_empty())
                .map_or_else(|| home.join(default), PathBuf::from),
        )
    };
    let mut folders = HashMap::new();
    if let Some(claude) = dir("CLAUDE_CONFIG_DIR", ".claude") {
        tally(&mut folders, &claude.join("projects"), CLAUDE_DEPTH, now);
    }
    if let Some(codex) = dir("CODEX_HOME", ".codex") {
        tally(&mut folders, &codex.join("sessions"), CODEX_DEPTH, now);
    }
    folders
}

/// Adds the sessions under `dir`, down to `depth` folders, to `folders`.
fn tally(folders: &mut HashMap<PathBuf, Use>, dir: &Path, depth: usize, now: SystemTime) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if kind.is_dir() {
            if depth > 1 {
                tally(folders, &path, depth - 1, now);
            }
            continue;
        }
        if path
            .extension()
            .is_none_or(|extension| extension != SESSION_EXTENSION)
        {
            continue;
        }
        let Some(changed) = entry.metadata().ok().and_then(|meta| meta.modified().ok()) else {
            continue;
        };
        let age = now.duration_since(changed).unwrap_or_default();
        if age > WINDOW {
            continue;
        }
        let Some(cwd) = session_cwd(&path) else {
            continue;
        };
        folders.entry(cwd).or_default().add(Use {
            sessions: 1,
            recent: u32::from(age <= RECENT),
            last: Some(changed),
        });
    }
}

/// The folder a session file says it ran in: the first `"cwd"` in its opening megabyte.
fn session_cwd(path: &Path) -> Option<PathBuf> {
    let mut file = File::open(path).ok()?;
    let mut read = Vec::new();
    let mut chunk = vec![0; CHUNK_BYTES];
    while read.len() < MAX_PREFIX_BYTES {
        let count = file.read(&mut chunk).ok()?;
        if count == 0 {
            break;
        }
        read.extend_from_slice(&chunk[..count]);
        if let Some(cwd) = cwd_in(&read) {
            return Some(cwd);
        }
    }
    None
}

fn cwd_in(text: &[u8]) -> Option<PathBuf> {
    let at = text
        .windows(CWD_KEY.len())
        .position(|window| window == CWD_KEY)?;
    let value = &text[at + CWD_KEY.len()..];
    let cwd: String = serde_json::Deserializer::from_slice(value)
        .into_iter::<String>()
        .next()?
        .ok()?;
    let cwd = PathBuf::from(cwd);
    cwd.is_absolute().then_some(cwd)
}

/// Folds `folders` into the projects they belong to, via `root_of`, keeping one entry per root.
pub(crate) fn by_root(
    folders: HashMap<PathBuf, Use>,
    mut root_of: impl FnMut(&Path) -> Option<PathBuf>,
) -> HashMap<PathBuf, Use> {
    let mut roots: HashMap<PathBuf, Use> = HashMap::new();
    for (folder, used) in folders {
        if let Some(root) = root_of(&folder) {
            roots.entry(root).or_default().add(used);
        }
    }
    roots
}

/// Repositories first, as a plain folder such as Documents is rarely what agents work on; then
/// the busiest of the last month, then the most recent.
pub(crate) fn rank(suggestions: &mut [ProjectSuggestion]) {
    suggestions.sort_by(|a, b| {
        (b.git, b.recent, b.last_used, &a.name).cmp(&(a.git, a.recent, a.last_used, &b.name))
    });
}

/// A folder no one means as a project: the home folder, the disk's root, a temporary one, or
/// one Ferro made for a thread with no project.
pub(crate) fn unlikely(path: &Path, home: &Path) -> bool {
    const TEMPORARY: [&str; 4] = [
        "/tmp",
        "/private/tmp",
        "/var/folders",
        "/private/var/folders",
    ];
    path.parent().is_none()
        || path == home
        || path.starts_with(home.join(crate::threads::scratch::ROOT))
        || path.starts_with(std::env::temp_dir())
        || TEMPORARY
            .iter()
            .any(|temporary| path.starts_with(temporary))
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW_SECS: u64 = 1_800_000_000;

    fn now() -> SystemTime {
        SystemTime::UNIX_EPOCH + Duration::from_secs(NOW_SECS)
    }

    fn write_session(path: &Path, body: &str, age: Duration) {
        fs::create_dir_all(path.parent().expect("a parent folder")).expect("folder made");
        fs::write(path, body).expect("session written");
        let file = File::options()
            .write(true)
            .open(path)
            .expect("session opens");
        file.set_modified(now() - age).expect("time set");
    }

    #[test]
    fn finds_the_folder_after_header_lines() {
        let text = b"{\"type\":\"mode\"}\n{\"type\":\"user\",\"cwd\":\"/Users/me/app\",\"x\":1}\n";
        assert_eq!(cwd_in(text), Some(PathBuf::from("/Users/me/app")));
    }

    #[test]
    fn reads_escaped_folders_and_refuses_relative_ones() {
        assert_eq!(
            cwd_in(br#"{"cwd":"/Users/me/my \"app\""}"#),
            Some(PathBuf::from("/Users/me/my \"app\""))
        );
        assert_eq!(cwd_in(br#"{"cwd":"app"}"#), None);
        assert_eq!(cwd_in(br#"{"type":"mode"}"#), None);
    }

    #[test]
    fn counts_sessions_by_age_and_skips_old_ones() {
        let dir = tempfile::tempdir().expect("temp dir");
        let app = r#"{"cwd":"/work/app"}"#;
        write_session(&dir.path().join("a/1.jsonl"), app, DAY);
        write_session(&dir.path().join("a/2.jsonl"), app, DAY * 40);
        write_session(&dir.path().join("b/3.jsonl"), app, DAY * 120);
        write_session(
            &dir.path().join("b/4.jsonl"),
            r#"{"cwd":"/work/site"}"#,
            DAY * 2,
        );
        write_session(&dir.path().join("b/notes.txt"), app, DAY);
        let mut folders = HashMap::new();
        tally(&mut folders, dir.path(), 2, now());
        assert_eq!(
            folders.get(Path::new("/work/app")),
            Some(&Use {
                sessions: 2,
                recent: 1,
                last: Some(now() - DAY)
            })
        );
        assert_eq!(
            folders
                .get(Path::new("/work/site"))
                .map(|used| used.sessions),
            Some(1)
        );
        assert_eq!(folders.len(), 2);
    }

    #[test]
    fn folds_folders_into_their_roots() {
        let one = |days: u64| Use {
            sessions: 1,
            recent: 1,
            last: Some(now() - DAY * u32::try_from(days).expect("small")),
        };
        let folders = HashMap::from([
            (PathBuf::from("/work/app"), one(3)),
            (PathBuf::from("/work/app-worktree"), one(1)),
            (PathBuf::from("/gone"), one(1)),
        ]);
        let roots = by_root(folders, |folder| {
            (folder != Path::new("/gone")).then(|| PathBuf::from("/work/app"))
        });
        assert_eq!(
            roots,
            HashMap::from([(
                PathBuf::from("/work/app"),
                Use {
                    sessions: 2,
                    recent: 2,
                    last: Some(now() - DAY)
                }
            )])
        );
    }

    #[test]
    fn ranks_repositories_first_then_by_recent_use() {
        let folder = |name: &str, git: bool, recent: u32, last: i64| ProjectSuggestion {
            path: PathBuf::from(format!("/work/{name}")),
            name: name.to_owned(),
            git,
            sessions: recent,
            recent,
            last_used: ferro_protocol::Millis(last),
        };
        let mut suggestions = [
            folder("Documents", false, 9, 5),
            folder("quiet", true, 1, 9),
            folder("busy", true, 6, 1),
            folder("fresh", true, 1, 10),
        ];
        rank(&mut suggestions);
        let names: Vec<&str> = suggestions.iter().map(|each| each.name.as_str()).collect();
        assert_eq!(names, ["busy", "fresh", "quiet", "Documents"]);
    }

    #[test]
    fn leaves_out_home_root_and_temporary_folders() {
        let home = Path::new("/Users/me");
        assert!(unlikely(home, home));
        assert!(unlikely(Path::new("/"), home));
        assert!(unlikely(Path::new("/private/tmp/claude/scratch"), home));
        assert!(!unlikely(Path::new("/Users/me/app"), home));
        assert!(unlikely(&home.join("Ferro/make-a-logo"), home));
    }
}
