//! A thread named by a small model: from its first message once it's created, and again from the
//! agent's first reply when the message alone was too vague. Until then, and whenever the model
//! can't, the thread keeps the first line of its message. A name the user gave is never replaced,
//! and a branch is renamed only while it's still Ferro's placeholder and nobody else knows it.

mod ask;

use std::sync::Arc;

use ferro_protocol::{EventBody, ItemKind, Notice, Thread, ThreadId, ThreadKind};

use self::ask::Named;
use super::title::title;
use super::{BRANCH_PREFIX, SHORT_ID_CHARS, Threads};
use crate::git;

/// Tries `ferro/name`, then `ferro/name-2` and on, before leaving the placeholder.
const MAX_BRANCH_TRIES: usize = 9;

impl Threads {
    /// Names a new thread from its first message, in the background.
    pub(super) fn name_later(self: &Arc<Self>, thread: ThreadId, request: String) {
        let threads = Arc::clone(self);
        tokio::spawn(async move { threads.name(thread, &request, None).await });
    }

    /// After a thread's first turn, names it again with the agent's reply when it still has its
    /// placeholder: its message was too vague, or the first try failed.
    pub(super) fn name_after_first_reply(self: &Arc<Self>, thread: ThreadId) {
        let Ok(events) = self.store.events(thread, 0) else {
            return;
        };
        let mut request = None;
        let mut turns = 0;
        let mut reply = None;
        for event in events {
            match event.body {
                EventBody::TurnStarted { prompt, .. } => {
                    turns += 1;
                    request.get_or_insert(prompt);
                }
                EventBody::Item { item, .. } => {
                    if let ItemKind::AssistantMessage { text } = item.kind {
                        reply = Some(text);
                    }
                }
                _ => {}
            }
        }
        let (Some(request), Some(reply), 1) = (request, reply, turns) else {
            return;
        };
        if !self.has_placeholder(thread, &request) {
            return;
        }
        let threads = Arc::clone(self);
        tokio::spawn(async move { threads.name(thread, &request, Some(&reply)).await });
    }

    async fn name(&self, thread: ThreadId, request: &str, reply: Option<&str>) {
        let Ok(Some(record)) = self.store.thread(thread) else {
            return;
        };
        let Ok(Ok(program)) = self.providers.program(record.provider).await else {
            return;
        };
        let Some(Named::Names { title, branch }) =
            ask::ask(record.provider, &program, request, reply).await
        else {
            return;
        };
        // The user may have renamed it while the model thought.
        if !self.has_placeholder(thread, request) {
            return;
        }
        match self.store.set_title(thread, &title) {
            Ok(Some(named)) => self.notify(Notice::ThreadUpdated(Box::new(named))),
            Ok(None) => return,
            Err(error) => {
                tracing::warn!(%thread, %error, "couldn't save the thread's name");
                return;
            }
        }
        if let Some(branch) = branch {
            self.rename_branch(&record, &branch).await;
        }
    }

    fn has_placeholder(&self, thread: ThreadId, request: &str) -> bool {
        matches!(self.store.thread(thread), Ok(Some(record)) if record.title == title(request))
    }

    /// Gives a task's worktree branch a readable name, while it's still `ferro/<id>` and hasn't
    /// been pushed.
    async fn rename_branch(&self, record: &Thread, words: &str) {
        let placeholder = format!(
            "{BRANCH_PREFIX}{}",
            &record.id.to_string()[..SHORT_ID_CHARS]
        );
        let dir = &record.worktree.path;
        if record.kind != ThreadKind::Task
            || record.worktree.branch != placeholder
            || git::has_upstream(dir, &placeholder).await
        {
            return;
        }
        let mut name = None;
        for attempt in 1..=MAX_BRANCH_TRIES {
            let candidate = match attempt {
                1 => format!("{BRANCH_PREFIX}{words}"),
                _ => format!("{BRANCH_PREFIX}{words}-{attempt}"),
            };
            if git::new_branch_ok(dir, &candidate).await.is_ok() {
                name = Some(candidate);
                break;
            }
        }
        let Some(name) = name else { return };
        if let Err(error) = git::rename_branch(dir, &placeholder, &name).await {
            tracing::warn!(thread = %record.id, %error, "couldn't rename the thread's branch");
            return;
        }
        match self.store.set_branch(record.id, &name) {
            Ok(Some(renamed)) => self.notify(Notice::ThreadUpdated(Box::new(renamed))),
            Ok(None) => {}
            Err(error) => {
                tracing::warn!(thread = %record.id, %error, "couldn't save the branch");
                // Put git back in step with what Ferro has.
                if let Err(error) = git::rename_branch(dir, &name, &placeholder).await {
                    tracing::warn!(thread = %record.id, %error, "couldn't undo the branch rename");
                }
            }
        }
    }
}
