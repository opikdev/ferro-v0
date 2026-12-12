//! A one-off, read-only agent session that answers one prompt: how the Reviewer and the Planner
//! run.

use std::time::Duration;

use ferro_agents::{AgentEvent, Mode, Session, SessionError, SessionParams};
use ferro_protocol::{Answer, Item, ItemKind, Provider, RequestKind};
use tokio::sync::mpsc;

#[derive(Debug, thiserror::Error)]
pub(crate) enum AskError {
    #[error("starting the {who}: {source}")]
    Start {
        who: &'static str,
        source: SessionError,
    },
    #[error("the {who} stopped without answering{}", .why.as_deref().map_or_default(|why| format!(": {why}")))]
    Stopped {
        who: &'static str,
        why: Option<String>,
    },
    #[error("the {who} took longer than {} minutes", .limit.as_secs() / 60)]
    TimedOut { who: &'static str, limit: Duration },
}

/// Who answers, and how long they get.
pub(crate) struct Asked {
    pub(crate) who: &'static str,
    pub(crate) limit: Duration,
}

/// What a read-only session did on the way to its answer.
pub(crate) enum Seen<'a> {
    Item(&'a Item),
    /// What it cost, in millionths of a US dollar.
    Spent(u64),
}

/// Runs a read-only session on `prompt` and returns its answer: its last message, or the plan it
/// hands over. What it does along the way goes to `seen`. Anything but reading is refused.
pub(crate) async fn ask(
    asked: &Asked,
    provider: Provider,
    params: SessionParams,
    prompt: &str,
    mut seen: impl FnMut(Seen<'_>),
) -> Result<String, AskError> {
    let who = asked.who;
    let start = |source| AskError::Start { who, source };
    let (events, mut received) = mpsc::unbounded_channel();
    let mut session = Session::start(
        provider,
        SessionParams {
            mode: Mode::Plan,
            resume: None,
            ..params
        },
        events,
    )
    .await
    .map_err(start)?;
    session.send(prompt).map_err(start)?;

    tokio::time::timeout(asked.limit, async {
        let mut last = None;
        while let Some(event) = received.recv().await {
            match event {
                AgentEvent::Item(item) => {
                    match &item.kind {
                        ItemKind::AssistantMessage { text } if !text.is_empty() => {
                            last = Some(text.clone());
                        }
                        // In plan mode an agent may hand its answer over as a plan.
                        ItemKind::Request(request) => match &request.kind {
                            RequestKind::PlanReview { markdown } => return Ok(markdown.clone()),
                            _ => session.answer(request, &Answer::Deny).map_err(start)?,
                        },
                        _ => {}
                    }
                    seen(Seen::Item(&item));
                }
                AgentEvent::Spent(micros) => seen(Seen::Spent(micros)),
                AgentEvent::TurnEnded { error, .. } => {
                    return last.ok_or(AskError::Stopped { who, why: error });
                }
                AgentEvent::Exited { error } => {
                    return Err(AskError::Stopped { who, why: error });
                }
                _ => {}
            }
        }
        Err(AskError::Stopped { who, why: None })
    })
    .await
    .map_err(|_| AskError::TimedOut {
        who,
        limit: asked.limit,
    })?
}

/// The JSON object in an agent's reply, which may wrap it in prose or a code fence.
pub(crate) fn json_in(answer: &str) -> Option<&str> {
    let start = answer.find('{')?;
    let end = answer.rfind('}')?;
    answer.get(start..=end)
}
