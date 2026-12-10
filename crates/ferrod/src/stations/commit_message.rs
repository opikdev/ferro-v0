//! A commit message for a thread's change, written in the repository's own style.

use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

use tokio::process::Command;

use crate::git;

/// A small model is quick and cheap, and enough for one line.
const MODEL: &str = "haiku";
const TIMEOUT: Duration = Duration::from_secs(90);
const RECENT_SUBJECTS: usize = 12;
const MAX_SUBJECT_CHARS: usize = 100;

/// Asks Claude Code for a one-line message matching the repository's recent ones; falls back to
/// the thread's title when it can't.
pub(crate) async fn write(
    claude: Option<&Path>,
    worktree: &Path,
    base: &str,
    title: &str,
) -> String {
    let Some(claude) = claude else {
        return title.to_owned();
    };
    let recent = git::recent_subjects(worktree, RECENT_SUBJECTS)
        .await
        .unwrap_or_default();
    let stat = git::diff_stat(worktree, base).await.unwrap_or_default();
    let prompt = format!(
        "Write the subject line of a git commit for this change. Match the style of the \
         repository's recent subjects. Reply with the subject line only.\n\n\
         The task: {title}\n\nRecent subjects:\n{recent}\n\nFiles changed:\n{stat}"
    );
    let output = tokio::time::timeout(
        TIMEOUT,
        Command::new(claude)
            .args(["-p", "--model", MODEL, "--output-format", "text", &prompt])
            .current_dir(worktree)
            .env("PATH", ferro_agents::user_path())
            .stdin(Stdio::null())
            .kill_on_drop(true)
            .output(),
    )
    .await;
    match output {
        Ok(Ok(output)) if output.status.success() => {
            subject(&String::from_utf8_lossy(&output.stdout)).unwrap_or_else(|| title.to_owned())
        }
        _ => title.to_owned(),
    }
}

/// The first usable line of a model's reply, stripped of quotes and fences it may add.
fn subject(reply: &str) -> Option<String> {
    let line = reply
        .lines()
        .map(|line| line.trim().trim_matches(['`', '"', '\'']).trim())
        .find(|line| !line.is_empty())?;
    (line.chars().count() <= MAX_SUBJECT_CHARS).then(|| line.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_the_first_real_line_of_a_reply() {
        assert_eq!(
            subject("\n```\nfeat(calc): add negate\n```\n").as_deref(),
            Some("feat(calc): add negate")
        );
        assert_eq!(
            subject("\"Add a negate function\"").as_deref(),
            Some("Add a negate function")
        );
        assert_eq!(subject(&"x".repeat(101)), None);
        assert_eq!(subject("  \n"), None);
    }
}
