use std::fmt::Write as _;

use ferro_protocol::{
    EventBody, ItemKind, ItemStatus, Notice, Stage, Thread, ThreadEvent, ThreadId, ThreadKind,
    TurnId,
};

use super::{ThreadError, Threads};
use crate::git;

/// How much of the conversation a new session is told, from the end; older turns drop first.
const RECAP_LIMIT: usize = 24 * 1024;

const RECAP_INTRO: &str = "You're picking up a conversation with the user. The session you \
     had for it ended, so here is what was said so far, oldest first; the files are as these \
     turns left them.";

impl Threads {
    /// Takes back `turn` and every turn after it. The worktree goes back to how it was before
    /// `turn`, the transcript drops those turns, and the agent's next session starts fresh with a
    /// recap: no provider can yet rewind its own session to a given message.
    pub(crate) async fn rewind(
        &self,
        thread: ThreadId,
        turn: TurnId,
    ) -> Result<Thread, ThreadError> {
        let record = self.record(thread)?;
        if record.archived_at.is_some() {
            return Err(ThreadError::Archived);
        }
        if record.kind == ThreadKind::Goal {
            return Err(ThreadError::NotRewindable(
                "a goal has no worktree to rewind",
            ));
        }
        // Once a commit left the worktree, taking turns back would part the branch from the PR.
        if record
            .line
            .as_ref()
            .is_some_and(|line| matches!(line.stage, Stage::Merge | Stage::Done))
        {
            return Err(ThreadError::NotRewindable("its change has already shipped"));
        }
        if self.line_working(thread) {
            return Err(ThreadError::Busy);
        }
        let (start, _) = self
            .store
            .turn_snapshots(thread, turn)?
            .ok_or(ThreadError::NoSnapshot)?;
        {
            let mut runs = self.runs.lock().await;
            if runs.get(&thread).is_some_and(|run| run.turn.is_some()) {
                return Err(ThreadError::Busy);
            }
            // The session remembers the turns taken back, so it has to go.
            runs.remove(&thread);
        }
        git::restore(&record.worktree.path, &start).await?;
        self.store.set_agent_session(thread, None)?;
        self.append(thread, EventBody::TurnsRewound { from: turn })?;
        if record.line.is_some() {
            self.update_line(thread, |line| {
                line.stage = Stage::Build;
                line.rounds = 0;
                line.gate = None;
            })?;
        }
        let rewound = self.record(thread)?;
        self.notify(Notice::ThreadUpdated(Box::new(rewound.clone())));
        Ok(rewound)
    }

    /// What a new session hears before its first message, when the thread already has turns.
    pub(super) fn recap_for(&self, thread: ThreadId) -> Result<Option<String>, ThreadError> {
        Ok(recap(&self.store.events(thread, 0)?))
    }
}

/// The conversation so far, each prompt with the agent's replies, turns taken back left out.
fn recap(events: &[ThreadEvent]) -> Option<String> {
    struct Said {
        turn: TurnId,
        prompt: String,
        replies: Vec<(String, String)>,
    }
    let mut turns: Vec<Said> = Vec::new();
    for event in events {
        match &event.body {
            EventBody::TurnStarted { turn, prompt, .. } => turns.push(Said {
                turn: *turn,
                prompt: prompt.clone(),
                replies: Vec::new(),
            }),
            EventBody::Item { turn, item } => {
                let ItemKind::AssistantMessage { text } = &item.kind else {
                    continue;
                };
                if item.status != ItemStatus::Done {
                    continue;
                }
                let Some(said) = turns.iter_mut().find(|said| said.turn == *turn) else {
                    continue;
                };
                match said.replies.iter_mut().find(|(id, _)| *id == item.id) {
                    Some((_, reply)) => reply.clone_from(text),
                    None => said.replies.push((item.id.clone(), text.clone())),
                }
            }
            EventBody::TurnsRewound { from } => {
                if let Some(at) = turns.iter().position(|said| said.turn == *from) {
                    turns.truncate(at);
                }
            }
            _ => {}
        }
    }
    let mut told = String::new();
    for said in turns.iter().rev() {
        let mut block = format!("User: {}\n", said.prompt.trim());
        for (_, reply) in &said.replies {
            // Writing to a String can't fail.
            let _ = write!(block, "\nYou: {}\n", reply.trim());
        }
        if told.len() + block.len() > RECAP_LIMIT {
            break;
        }
        told.insert_str(0, &format!("{block}\n"));
    }
    (!told.is_empty()).then(|| format!("{RECAP_INTRO}\n\n<conversation>\n{told}</conversation>"))
}

#[cfg(test)]
mod tests {
    use ferro_protocol::{Item, Millis, PromptSource, ThreadId, TurnStatus};

    use super::*;

    fn event(body: EventBody) -> ThreadEvent {
        ThreadEvent {
            thread: ThreadId::new(),
            seq: 0,
            at: Millis(0),
            body,
        }
    }

    fn turn(turn: TurnId, prompt: &str, reply: &str) -> Vec<ThreadEvent> {
        let said = |status| Item {
            id: format!("{turn}-reply"),
            status,
            kind: ItemKind::AssistantMessage {
                text: reply.to_owned(),
            },
        };
        vec![
            event(EventBody::TurnStarted {
                turn,
                prompt: prompt.to_owned(),
                source: PromptSource::User,
                attachments: Vec::new(),
            }),
            event(EventBody::Item {
                turn,
                item: said(ItemStatus::Running),
            }),
            event(EventBody::Item {
                turn,
                item: said(ItemStatus::Done),
            }),
            event(EventBody::TurnEnded {
                turn,
                status: TurnStatus::Completed,
                error: None,
                duration_ms: None,
                cost_micros: None,
                model: None,
            }),
        ]
    }

    #[test]
    fn a_recap_tells_the_turns_kept_and_leaves_out_those_taken_back() {
        let [first, second, third] = [TurnId::new(), TurnId::new(), TurnId::new()];
        let mut events = turn(first, "Add dark mode", "Done, it follows the system.");
        events.extend(turn(second, "Make it blue", "Made it blue."));
        events.push(event(EventBody::TurnsRewound { from: second }));
        events.extend(turn(third, "Make it green", "Made it green."));

        let told = recap(&events).expect("a recap");

        assert!(told.contains(
            "User: Add dark mode\n\nYou: Done, it follows the system.\n\nUser: Make it green\n\nYou: Made it green.\n"
        ));
        assert!(!told.contains("blue"), "{told}");
    }

    #[test]
    fn a_thread_with_no_turns_left_has_nothing_to_recap() {
        let first = TurnId::new();
        let mut events = turn(first, "Add dark mode", "Done.");
        events.push(event(EventBody::TurnsRewound { from: first }));

        assert_eq!(recap(&events), None);
    }
}
