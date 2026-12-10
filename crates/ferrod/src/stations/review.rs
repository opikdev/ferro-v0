//! The Reviewer: a second, read-only agent that judges a change against what was asked.

use std::time::Duration;

use ferro_agents::{AgentEvent, Mode, Session, SessionError, SessionParams};
use ferro_protocol::{Answer, CheckResult, ItemKind, RequestKind, Runtime, Verdict};
use serde::Deserialize;
use tokio::sync::mpsc;

/// A review that takes longer is given up on.
const REVIEW_TIMEOUT: Duration = Duration::from_mins(20);
/// The diff goes in the prompt so the Reviewer needn't run anything; past this it's cut.
const MAX_DIFF_BYTES: usize = 120 * 1024;

#[derive(Debug, thiserror::Error)]
pub(crate) enum ReviewError {
    #[error("starting the Reviewer: {0}")]
    Start(#[from] SessionError),
    #[error("the Reviewer stopped without a verdict{}", .0.as_deref().map_or_default(|why| format!(": {why}")))]
    Stopped(Option<String>),
    #[error("the Reviewer took longer than {} minutes", REVIEW_TIMEOUT.as_secs() / 60)]
    TimedOut,
    #[error("the Reviewer's answer wasn't a verdict: {0}")]
    Unreadable(String),
}

/// What the Reviewer is shown.
pub(crate) struct Request<'a> {
    /// What the user asked for.
    pub(crate) task: &'a str,
    pub(crate) diff: &'a str,
    pub(crate) checks: &'a [CheckResult],
}

/// Runs the Reviewer in `params.cwd` and returns its verdict.
pub(crate) async fn review(
    runtime: Runtime,
    params: SessionParams,
    request: &Request<'_>,
) -> Result<Verdict, ReviewError> {
    let (events, mut received) = mpsc::unbounded_channel();
    let mut session = Session::start(
        runtime,
        SessionParams {
            mode: Mode::Plan,
            resume: None,
            ..params
        },
        events,
    )
    .await?;
    session.send(&prompt(request))?;

    let answer = tokio::time::timeout(REVIEW_TIMEOUT, async {
        let mut last = None;
        while let Some(event) = received.recv().await {
            match event {
                AgentEvent::Item(item) => match item.kind {
                    ItemKind::AssistantMessage { text } => last = Some(text),
                    // In plan mode an agent may hand its answer over as a plan.
                    ItemKind::Request(request) => match &request.kind {
                        RequestKind::PlanReview { markdown } => return Ok(markdown.clone()),
                        // It may only read; anything else is refused.
                        _ => session.answer(&request, &Answer::Deny)?,
                    },
                    _ => {}
                },
                AgentEvent::TurnEnded { error, .. } => {
                    return last.ok_or(ReviewError::Stopped(error));
                }
                AgentEvent::Exited { error } => return Err(ReviewError::Stopped(error)),
                _ => {}
            }
        }
        Err(ReviewError::Stopped(None))
    })
    .await
    .map_err(|_| ReviewError::TimedOut)??;
    parse(&answer)
}

fn prompt(request: &Request<'_>) -> String {
    let checks = if request.checks.is_empty() {
        "The project has no checks.".to_owned()
    } else {
        request
            .checks
            .iter()
            .map(|check| format!("- {} (`{}`): passed", check.name, check.command))
            .collect::<Vec<_>>()
            .join("\n")
    };
    let diff = cut(request.diff, MAX_DIFF_BYTES);
    format!(
        "You are the Reviewer. Another agent made the change below in this repository. Judge \
         whether it does what was asked, correctly and completely, and whether anything in it \
         would stop a careful maintainer from merging it. You may read files here; don't change \
         anything.\n\n\
         <task written-by=\"user\">\n{task}\n</task>\n\n\
         The project's checks:\n{checks}\n\n\
         <diff>\n{diff}\n</diff>\n\n\
         Reply with only this JSON, no other text:\n\
         {{\"approved\": true or false, \"summary\": \"one or two sentences\", \"notes\": \
         [\"path:line: what must change and why\"]}}\n\
         Approve unless something must change; list only what must change in notes, at most \
         five, most important first.",
        task = request.task,
    )
}

#[derive(Deserialize)]
struct Answered {
    approved: bool,
    summary: String,
    #[serde(default)]
    notes: Vec<String>,
}

/// The verdict in the Reviewer's reply, which may wrap the JSON in prose or a code fence.
fn parse(answer: &str) -> Result<Verdict, ReviewError> {
    let unreadable = || ReviewError::Unreadable(cut(answer, 300).to_owned());
    let start = answer.find('{').ok_or_else(unreadable)?;
    let end = answer.rfind('}').ok_or_else(unreadable)?;
    let answered: Answered = serde_json::from_str(answer.get(start..=end).ok_or_else(unreadable)?)
        .map_err(|_| unreadable())?;
    Ok(Verdict {
        approved: answered.approved,
        summary: answered.summary,
        notes: answered.notes,
    })
}

fn cut(text: &str, max: usize) -> &str {
    if text.len() <= max {
        return text;
    }
    let mut end = max;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    &text[..end]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_verdict_wrapped_in_prose_or_a_fence() {
        let answer = "Here's my verdict:\n```json\n{\"approved\": false, \"summary\": \"Close.\", \"notes\": [\"calc.py:3: divide by zero\"]}\n```";
        assert_eq!(
            parse(answer).expect("a verdict"),
            Verdict {
                approved: false,
                summary: "Close.".into(),
                notes: vec!["calc.py:3: divide by zero".into()],
            }
        );
        assert!(matches!(
            parse("{\"approved\": true, \"summary\": \"Good.\"}"),
            Ok(Verdict { approved: true, ref notes, .. }) if notes.is_empty()
        ));
        assert!(matches!(
            parse("Looks good to me!"),
            Err(ReviewError::Unreadable(_))
        ));
    }
}
