use std::collections::HashMap;
use std::path::Path;

use ferro_agents::Resume;
use ferro_protocol::{
    EventBody, Millis, Notice, Provider, Queue, Thread, ThreadEvent, ThreadId, ThreadKind,
    ThreadState, TurnId,
};
use serde_json::Value;

use super::{SNAPSHOT_REFS, Start, TURN_END, TURN_START, ThreadError, Threads};
use crate::git;

const FORK_TITLE_PREFIX: &str = "Fork of ";
/// `-2` to `-9` on the forked thread's branch before falling back to the fork's own id.
const MAX_BRANCH_TRIES: usize = 9;

impl Threads {
    /// Starts a new thread from `turn`: the conversation up to it and the files as it left them,
    /// on a branch of its own. Claude and Codex copy their session when `turn` is the latest
    /// one; otherwise the fork's first session hears a recap, as after a rewind.
    pub(crate) async fn fork(&self, thread: ThreadId, turn: TurnId) -> Result<Thread, ThreadError> {
        let record = self.record(thread)?;
        let (events, cut, end) = self.fork_point(&record, turn).await?;
        let project = self
            .store
            .project(record.project)?
            .ok_or(ThreadError::NoProject(record.project))?;
        let resume = self.store.resume(thread)?;

        let id = ThreadId::new();
        let branch = free_branch(&project.path, &record.worktree.branch).await;
        let mut worktree = self
            .new_worktree(
                &project,
                id,
                &format!("{end}^"),
                branch.as_deref(),
                Start::Local,
            )
            .await?;
        // The fork lands where the thread it came from would, and shows the same changes.
        worktree.base.clone_from(&record.worktree.base);
        worktree.target.clone_from(&record.worktree.target);
        let copied = &events[..=cut];
        let turns: HashMap<TurnId, TurnId> = copied
            .iter()
            .filter_map(|event| match event.body {
                EventBody::TurnStarted { turn, .. } => Some((turn, TurnId::new())),
                _ => None,
            })
            .collect();
        let filled = async {
            git::restore(&worktree.path, &end).await?;
            self.keep_snapshots(thread, &project.path, &turns).await
        }
        .await;
        let snapshots = match filled {
            Ok(snapshots) => snapshots,
            Err(error) => {
                git::discard_worktree(&project.path, &worktree.path, &worktree.branch).await;
                return Err(error);
            }
        };

        let now = Millis::now();
        let fork = Thread {
            id,
            project: record.project,
            title: format!("{FORK_TITLE_PREFIX}{}", record.title),
            kind: ThreadKind::Task,
            goal: None,
            provider: record.provider,
            model: record.model.clone(),
            effort: record.effort,
            state: ThreadState::Idle,
            worktree,
            line: None,
            created_at: now,
            updated_at: now,
            archived_at: None,
            pinned_at: None,
            asks: None,
            queue: Queue::default(),
            agent: record.agent.clone(),
        };
        self.store.insert_thread(&fork)?;
        self.copy_log(&record, id, copied, &turns, &snapshots)
            .await?;
        let latest = copied.iter().rev().find_map(|event| match event.body {
            EventBody::TurnStarted { turn, .. } => Some(turn),
            _ => None,
        }) == last_turn(&events);
        if latest
            && copies_sessions(record.provider)
            && let Some(Resume::Continue(session) | Resume::Fork(session)) = resume
        {
            self.store.set_fork_session(id, &session)?;
        }
        tracing::info!(thread = %id, from = %thread, %turn, "forked a thread");
        let fork = self.store.thread(id)?.ok_or(ThreadError::NoThread(id))?;
        self.notify(Notice::ThreadUpdated(Box::new(fork.clone())));
        Ok(fork)
    }

    /// The thread's log, where `turn` ends in it, and the snapshot of the files it left.
    async fn fork_point(
        &self,
        record: &Thread,
        turn: TurnId,
    ) -> Result<(Vec<ThreadEvent>, usize, String), ThreadError> {
        if record.archived_at.is_some() {
            return Err(ThreadError::Archived);
        }
        if record.kind == ThreadKind::Goal {
            return Err(ThreadError::NotForkable("a goal has no files of its own"));
        }
        if !self.in_git(record)? {
            return Err(ThreadError::NotForkable("its folder isn't in git"));
        }
        let events = self.store.events(record.id, 0)?;
        let cut = events
            .iter()
            .position(|event| matches!(event.body, EventBody::TurnEnded { turn: ended, .. } if ended == turn))
            .ok_or(ThreadError::NotForkable("that turn hasn't finished"))?;
        let end = match self.store.turn_snapshots(record.id, turn)? {
            Some((_, Some(end))) => end,
            // The latest turn just ended and its snapshot is still being taken: the files are
            // as it left them.
            Some((_, None)) if last_turn(&events) == Some(turn) => {
                git::snapshot(&record.worktree.path, None).await?
            }
            _ => return Err(ThreadError::NoSnapshot),
        };
        Ok((events, cut, end))
    }

    /// Gives the fork `copied`, the log up to where it was forked, then a note that it was.
    async fn copy_log(
        &self,
        record: &Thread,
        fork: ThreadId,
        copied: &[ThreadEvent],
        turns: &HashMap<TurnId, TurnId>,
        snapshots: &[(TurnId, String, Option<String>)],
    ) -> Result<(), ThreadError> {
        for (turn, start, end) in snapshots {
            self.store
                .copy_turn_snapshots(fork, *turn, start, end.as_deref())?;
        }
        let folders = self.attachments.copy_thread(record.id, fork).await?;
        let by_text: HashMap<String, TurnId> = turns
            .iter()
            .map(|(old, &new)| (old.to_string(), new))
            .collect();
        for event in copied {
            let body = remapped(&event.body, &by_text, folders.as_ref());
            self.store.append(fork, event.at, body)?;
        }
        self.store.append(
            fork,
            Millis::now(),
            EventBody::Forked {
                from: record.id,
                title: record.title.clone(),
            },
        )?;
        Ok(())
    }

    /// Keeps the snapshots of each copied turn under the fork's turn ids too, so they outlive
    /// the thread forked from. The snapshots each copied turn gets, by its new id.
    async fn keep_snapshots(
        &self,
        thread: ThreadId,
        repo: &Path,
        turns: &HashMap<TurnId, TurnId>,
    ) -> Result<Vec<(TurnId, String, Option<String>)>, ThreadError> {
        let mut kept = Vec::with_capacity(turns.len());
        for (&old, &new) in turns {
            let Some((start, end)) = self.store.turn_snapshots(thread, old)? else {
                continue;
            };
            let edges = [(TURN_START, Some(&start)), (TURN_END, end.as_ref())];
            for (edge, commit) in edges {
                if let Some(commit) = commit {
                    git::keep_ref(repo, &format!("{SNAPSHOT_REFS}{new}/{edge}"), commit).await?;
                }
            }
            kept.push((new, start, end));
        }
        Ok(kept)
    }

    /// Pending forks of `session` would copy turns they don't have, once it carries on; they
    /// hear a recap instead.
    pub(super) fn session_moves_on(&self, thread: ThreadId) -> rusqlite::Result<()> {
        if let Some(Resume::Continue(session)) = self.store.resume(thread)? {
            self.store.drop_forks_of(&session)?;
        }
        Ok(())
    }
}

/// Whether the agent can copy a session; Antigravity can't, so its forks hear a recap.
fn copies_sessions(provider: Provider) -> bool {
    matches!(provider, Provider::Claude | Provider::Codex)
}

fn last_turn(events: &[ThreadEvent]) -> Option<TurnId> {
    events.iter().rev().find_map(|event| match event.body {
        EventBody::TurnStarted { turn, .. } => Some(turn),
        _ => None,
    })
}

/// `branch` with the first free `-2`…`-9` on it, or `None` for the fork's own placeholder.
async fn free_branch(repo: &Path, branch: &str) -> Option<String> {
    for attempt in 2..=MAX_BRANCH_TRIES {
        let candidate = format!("{branch}-{attempt}");
        if git::new_branch_ok(repo, &candidate).await.is_ok() {
            return Some(candidate);
        }
    }
    None
}

/// `body` with each copied turn's new id, and attachments in the fork's own folder.
fn remapped(
    body: &EventBody,
    turns: &HashMap<String, TurnId>,
    folders: Option<&(String, String)>,
) -> EventBody {
    let mut value = serde_json::to_value(body).expect("an event serializes");
    remap(&mut value, turns, folders);
    serde_json::from_value(value).expect("remapping ids keeps the event's shape")
}

fn remap(value: &mut Value, turns: &HashMap<String, TurnId>, folders: Option<&(String, String)>) {
    match value {
        Value::String(text) => {
            if let Some(turn) = turns.get(text.as_str()) {
                *text = turn.to_string();
            } else if let Some((from, to)) = folders
                && let Some(rest) = text.strip_prefix(from.as_str())
            {
                *text = format!("{to}{rest}");
            }
        }
        Value::Array(items) => items
            .iter_mut()
            .for_each(|item| remap(item, turns, folders)),
        Value::Object(fields) => fields
            .values_mut()
            .for_each(|field| remap(field, turns, folders)),
        Value::Null | Value::Bool(_) | Value::Number(_) => {}
    }
}

#[cfg(test)]
mod tests {
    use ferro_protocol::{Item, ItemKind, ItemStatus};

    use super::*;

    #[test]
    fn a_copied_event_gets_the_new_turn_and_attachment_folder() {
        let old = TurnId::new();
        let new = TurnId::new();
        let turns = HashMap::from([(old.to_string(), new)]);
        let folders = ("/a/old".to_owned(), "/a/new".to_owned());
        let body = EventBody::Item {
            turn: old,
            item: Item {
                id: "i1".into(),
                status: ItemStatus::Done,
                kind: ItemKind::AssistantMessage {
                    text: "see /a/old/x.png".into(),
                },
            },
        };

        let copied = remapped(&body, &turns, Some(&folders));

        let EventBody::Item { turn, item } = copied else {
            panic!("still an item");
        };
        assert_eq!(turn, new);
        assert_eq!(
            item.kind,
            ItemKind::AssistantMessage {
                text: "see /a/old/x.png".into()
            },
            "only whole paths change, not text that mentions one"
        );
    }

    #[test]
    fn an_attachment_path_moves_to_the_forks_folder() {
        let folders = ("/a/old".to_owned(), "/a/new".to_owned());
        let mut value = serde_json::json!({ "path": "/a/old/7/x.png", "name": "x.png" });

        remap(&mut value, &HashMap::new(), Some(&folders));

        assert_eq!(
            value,
            serde_json::json!({ "path": "/a/new/7/x.png", "name": "x.png" })
        );
    }
}
