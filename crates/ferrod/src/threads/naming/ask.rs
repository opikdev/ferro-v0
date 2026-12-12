//! One quick call to a small model, through the thread's own agent CLI, that names a thread and
//! its branch from what the user asked.

use std::fmt::Write as _;
use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

use ferro_protocol::Provider;
use serde::Deserialize;
use tokio::process::Command;

const TIMEOUT: Duration = Duration::from_secs(60);
const CLAUDE_MODEL: &str = "haiku";
const CODEX_MODEL: &str = "gpt-6-luna";
const MAX_TITLE_CHARS: usize = 60;
/// A longer title reads like an answer rather than a name.
const MAX_TITLE_WORDS: usize = 10;
const MAX_BRANCH_CHARS: usize = 30;
/// The start of a request names it; a pasted log or file needn't go whole.
const MAX_REQUEST_CHARS: usize = 4000;
const MAX_REPLY_CHARS: usize = 2000;

/// What the model made of the request.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum Named {
    Names {
        title: String,
        /// Lowercase words joined by hyphens, with no prefix.
        branch: Option<String>,
    },
    /// The request alone doesn't say what the work is, such as "hi" or a bare link.
    Vague,
}

/// Asks `provider`'s small model to name the work; the account's default model when it has no
/// small one. `None` when neither answers with a name that will do.
pub(super) async fn ask(
    provider: Provider,
    program: &Path,
    request: &str,
    reply: Option<&str>,
) -> Option<Named> {
    let prompt = prompt(request, reply);
    if let Some(model) = small_model(provider) {
        let named = run(provider, program, &prompt, Some(model)).await;
        if let Some(named) = named.as_deref().and_then(parse) {
            return Some(named);
        }
    }
    run(provider, program, &prompt, None)
        .await
        .as_deref()
        .and_then(parse)
}

fn small_model(provider: Provider) -> Option<&'static str> {
    match provider {
        Provider::Claude => Some(CLAUDE_MODEL),
        Provider::Codex => Some(CODEX_MODEL),
        // Its model names change with each release; low effort on its default is quick enough.
        Provider::Antigravity => None,
    }
}

fn prompt(request: &str, reply: Option<&str>) -> String {
    let mut prompt = format!(
        "You name a new piece of work from the user's first message. Don't answer the message \
         or do the work: name it.\n\
         Reply with JSON only, no fences: {{\"title\": \"...\", \"branch\": \"...\", \"vague\": \
         false}}\n\
         - title: 3 to 6 words, sentence case, in the message's language, no quotes or final \
         period, under 50 characters. Say what is being done, so the user recognizes it weeks \
         later.\n\
         - branch: 2 to 4 lowercase English words joined by hyphens, under 30 characters, no \
         prefix.\n\
         - vague: true only when you can't tell at all what the user wants: a greeting, \
         \"fix this\" with nothing else, or a bare link. A question is not vague.\n\n\
         The message:\n<message>\n{}\n</message>",
        cut(request, MAX_REQUEST_CHARS)
    );
    if let Some(reply) = reply {
        write!(
            prompt,
            "\n\nThe agent's first reply, which says what the work turned out to be:\n\
             <reply>\n{}\n</reply>",
            cut(reply, MAX_REPLY_CHARS)
        )
        .expect("writing to a String can't fail");
    }
    prompt
}

/// Runs one prompt with no tools and no saved session, away from any project so none of its
/// settings or hooks load; the reply's text, or `None` when the CLI fails.
async fn run(
    provider: Provider,
    program: &Path,
    prompt: &str,
    model: Option<&str>,
) -> Option<String> {
    let mut command = Command::new(program);
    match provider {
        Provider::Claude => {
            command.args([
                "-p",
                "--output-format",
                "text",
                "--tools",
                "",
                "--no-session-persistence",
            ]);
            if let Some(model) = model {
                command.args(["--model", model]);
            }
            command.arg(prompt);
        }
        Provider::Codex => {
            command.args([
                "exec",
                "--ephemeral",
                "--skip-git-repo-check",
                "--sandbox",
                "read-only",
                "-c",
                "model_reasoning_effort=\"low\"",
            ]);
            if let Some(model) = model {
                command.args(["--model", model]);
            }
            command.arg(prompt);
        }
        Provider::Antigravity => {
            command.args([
                "--output-format",
                "text",
                "--mode",
                "plan",
                "--effort",
                "low",
            ]);
            if let Some(model) = model {
                command.args(["--model", model]);
            }
            command.args(["-p", prompt]);
        }
    }
    let output = tokio::time::timeout(
        TIMEOUT,
        command
            .current_dir(std::env::temp_dir())
            .env("PATH", ferro_agents::user_path())
            .stdin(Stdio::null())
            .kill_on_drop(true)
            .output(),
    )
    .await;
    match output {
        Ok(Ok(output)) if output.status.success() => {
            Some(String::from_utf8_lossy(&output.stdout).into_owned())
        }
        Ok(Ok(output)) => {
            tracing::debug!(?provider, status = %output.status, "the namer's CLI failed");
            None
        }
        Ok(Err(error)) => {
            tracing::debug!(?provider, %error, "couldn't start the namer's CLI");
            None
        }
        Err(_) => {
            tracing::debug!(?provider, "the namer's CLI took too long");
            None
        }
    }
}

#[derive(Deserialize)]
struct Reply {
    #[serde(default)]
    title: String,
    #[serde(default)]
    branch: String,
    #[serde(default)]
    vague: bool,
}

/// The names in a model's reply, which may wrap its JSON in prose or fences; `None` when the
/// title is missing or reads like an answer rather than a name.
fn parse(reply: &str) -> Option<Named> {
    let start = reply.find('{')?;
    let end = reply.rfind('}')?;
    let reply: Reply = serde_json::from_str(reply.get(start..=end)?).ok()?;
    if reply.vague {
        return Some(Named::Vague);
    }
    let title = clean_title(&reply.title)?;
    Some(Named::Names {
        title,
        branch: slug(&reply.branch),
    })
}

fn clean_title(title: &str) -> Option<String> {
    let words: Vec<&str> = title.split_whitespace().collect();
    let joined = words.join(" ");
    let title = joined
        .trim_matches(['"', '\'', '`', '“', '”'])
        .trim_end_matches('.')
        .trim();
    let fits = !title.is_empty()
        && title.chars().count() <= MAX_TITLE_CHARS
        && words.len() <= MAX_TITLE_WORDS;
    fits.then(|| title.to_owned())
}

/// Lowercase letters and digits joined by single hyphens, cut at a hyphen to fit.
fn slug(branch: &str) -> Option<String> {
    let mut slug = String::new();
    for character in branch.to_lowercase().chars() {
        if character.is_ascii_alphanumeric() {
            slug.push(character);
        } else if !slug.is_empty() && !slug.ends_with('-') {
            slug.push('-');
        }
    }
    let mut slug = slug.trim_end_matches('-').to_owned();
    while slug.len() > MAX_BRANCH_CHARS {
        match slug.rfind('-') {
            Some(cut) => slug.truncate(cut),
            None => slug.truncate(MAX_BRANCH_CHARS),
        }
    }
    (!slug.is_empty()).then_some(slug)
}

fn cut(text: &str, max: usize) -> String {
    text.chars().take(max).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_json_wherever_the_model_put_it() {
        let reply = "Sure!\n```json\n{\"title\": \"Fix the login redirect.\", \"branch\": \
                     \"Fix login_redirect\", \"vague\": false}\n```";
        assert_eq!(
            parse(reply),
            Some(Named::Names {
                title: "Fix the login redirect".to_owned(),
                branch: Some("fix-login-redirect".to_owned()),
            })
        );
    }

    #[test]
    fn a_vague_request_waits_for_the_reply() {
        assert_eq!(parse(r#"{"title": "", "vague": true}"#), Some(Named::Vague));
    }

    #[test]
    fn refuses_a_title_that_answers_instead_of_naming() {
        let answer = r#"{"title": "This project is a stock ticker app that shows live prices for your watchlist"}"#;
        assert_eq!(parse(answer), None);
        assert_eq!(parse(r#"{"title": "  "}"#), None);
        assert_eq!(parse("no json here"), None);
    }

    #[test]
    fn a_branch_is_short_lowercase_words_cut_at_a_hyphen() {
        assert_eq!(slug("Add dark mode!").as_deref(), Some("add-dark-mode"));
        assert_eq!(
            slug("refactor-the-entire-billing-service-module").as_deref(),
            Some("refactor-the-entire-billing")
        );
        assert_eq!(slug("--").as_deref(), None);
    }
}
