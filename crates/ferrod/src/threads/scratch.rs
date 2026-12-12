//! "No project": threads started without a project, each in a new folder under `~/Ferro`, where
//! the user can find what the agent made.

use std::io;
use std::path::{Path, PathBuf};

use ferro_protocol::{Millis, ProjectColor, ProjectId, Worktree};

use super::{ThreadError, Threads};
use crate::store::StoredProject;

/// The folder in the user's home that holds a folder per thread.
pub(crate) const ROOT: &str = "Ferro";
const NAME: &str = "No project";
/// The words of a thread's title its folder is named after.
const FOLDER_WORDS: usize = 6;
const FOLDER_CHARS: usize = 48;
const UNNAMED: &str = "thread";

impl Threads {
    /// "No project", added the first time a thread starts without one.
    pub(super) fn scratch_project(&self) -> Result<StoredProject, ThreadError> {
        if let Some(project) = self
            .store
            .projects()?
            .into_iter()
            .find(|project| project.scratch)
        {
            return Ok(project);
        }
        let project = StoredProject {
            id: ProjectId::new(),
            name: NAME.to_owned(),
            path: self.user_home.join(ROOT),
            default_branch: None,
            added_at: Millis::now(),
            trusted_setup: None,
            color: Some(ProjectColor::Sand),
            letters: Some(String::new()),
            root_commit: None,
            scratch: true,
        };
        self.store.insert_project(&project)?;
        tracing::info!(project = %project.id, "added No project");
        Ok(project)
    }
}

/// A new folder for a thread, named after its title, beside the ones before it.
pub(super) async fn new_folder(root: &Path, title: &str) -> Result<Worktree, ThreadError> {
    tokio::fs::create_dir_all(root).await?;
    let name = folder_name(title);
    for attempt in 1.. {
        let path = match attempt {
            1 => root.join(&name),
            _ => root.join(format!("{name}-{attempt}")),
        };
        match tokio::fs::create_dir(&path).await {
            Ok(()) => return Ok(in_folder(path)),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error.into()),
        }
    }
    unreachable!("some numbered folder is free")
}

/// Outside git there's no branch to name.
fn in_folder(path: PathBuf) -> Worktree {
    Worktree {
        path,
        branch: String::new(),
        base: String::new(),
        target: String::new(),
    }
}

/// A title's first words, lowercase and joined with dashes, as a folder name anyone can read.
fn folder_name(title: &str) -> String {
    let words: Vec<String> = title
        .split(|c: char| !c.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .take(FOLDER_WORDS)
        .map(str::to_lowercase)
        .collect();
    let joined = words.join("-");
    let name: String = joined.chars().take(FOLDER_CHARS).collect();
    match name.trim_end_matches('-') {
        "" => UNNAMED.to_owned(),
        name => name.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_is_named_after_the_titles_first_words() {
        assert_eq!(
            folder_name("Cut a 30s teaser from launch.mp4, then add captions please"),
            "cut-a-30s-teaser-from-launch"
        );
        assert_eq!(folder_name("Café menu: prices"), "café-menu-prices");
        assert_eq!(folder_name("?!"), "thread");
    }

    #[tokio::test]
    async fn a_second_thread_with_the_same_title_gets_its_own_folder() {
        let root = tempfile::tempdir().unwrap();
        let first = new_folder(root.path(), "Make a logo").await.unwrap();
        let second = new_folder(root.path(), "Make a logo").await.unwrap();
        assert_eq!(first.path, root.path().join("make-a-logo"));
        assert_eq!(second.path, root.path().join("make-a-logo-2"));
        assert!(second.path.is_dir());
    }
}
