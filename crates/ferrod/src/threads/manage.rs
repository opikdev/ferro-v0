//! What the user does to a thread as a whole: rename, pin, archive and delete it.

use std::sync::Arc;

use ferro_protocol::{
    Attachment, Effort, GoalTasks, Millis, Notice, Stage, TaskRef, Thread, ThreadId, ThreadKind,
    ThreadRef, ThreadState,
};

use super::review::UNDO_REFS;
use super::{SNAPSHOT_REFS, ThreadError, Threads};
use crate::git;

const MAX_TITLE_CHARS: usize = 120;

/// The title as the user meant it: trimmed, its runs of whitespace one space each.
fn clean_title(title: &str) -> Result<String, ThreadError> {
    let clean = title.split_whitespace().collect::<Vec<_>>().join(" ");
    let chars = clean.chars().count();
    if chars == 0 || chars > MAX_TITLE_CHARS {
        return Err(ThreadError::BadTitle(MAX_TITLE_CHARS));
    }
    Ok(clean)
}

impl Threads {
    pub(crate) fn rename(&self, thread: ThreadId, title: &str) -> Result<Thread, ThreadError> {
        let title = clean_title(title)?;
        let renamed = self
            .store
            .set_title(thread, &title)?
            .ok_or(ThreadError::NoThread(thread))?;
        self.notify(Notice::ThreadUpdated(Box::new(renamed.clone())));
        Ok(renamed)
    }

    /// Takes effect from the next turn; one already running keeps its model.
    pub(crate) fn set_model(
        &self,
        thread: ThreadId,
        model: &str,
        effort: Option<Effort>,
    ) -> Result<Thread, ThreadError> {
        let updated = self
            .store
            .set_model(thread, model, effort)?
            .ok_or(ThreadError::NoThread(thread))?;
        self.notify(Notice::ThreadUpdated(Box::new(updated.clone())));
        Ok(updated)
    }

    pub(crate) async fn add_attachment(
        &self,
        name: &str,
        data: &str,
    ) -> Result<Attachment, ThreadError> {
        Ok(self.attachments.add(name, data).await?)
    }

    pub(crate) fn pin(&self, thread: ThreadId, pinned: bool) -> Result<Thread, ThreadError> {
        let at = pinned.then(Millis::now);
        let updated = self
            .store
            .set_pinned(thread, at)?
            .ok_or(ThreadError::NoThread(thread))?;
        self.notify(Notice::ThreadUpdated(Box::new(updated.clone())));
        Ok(updated)
    }

    /// Refused while anything on the thread is still going: hidden away, it would be forgotten.
    pub(crate) async fn archive(&self, thread: ThreadId) -> Result<Thread, ThreadError> {
        let record = self.record(thread)?;
        let waiting_for_ci = record
            .line
            .as_ref()
            .is_some_and(|line| line.stage == Stage::Merge && line.pr.is_some());
        if matches!(record.state, ThreadState::Running | ThreadState::NeedsYou)
            || waiting_for_ci
            || self.is_busy(thread).await
        {
            return Err(ThreadError::NotArchivable);
        }
        self.terminals.close_thread(thread);
        let archived = self
            .store
            .set_archived(thread, Some(Millis::now()))?
            .ok_or(ThreadError::NoThread(thread))?;
        self.notify(Notice::ThreadUpdated(Box::new(archived.clone())));
        Ok(archived)
    }

    pub(crate) fn unarchive(&self, thread: ThreadId) -> Result<Thread, ThreadError> {
        let record = self.record(thread)?;
        let project = self
            .store
            .project(record.project)?
            .ok_or(ThreadError::NoProject(record.project))?;
        if record.kind == ThreadKind::Task && record.worktree.path == project.path {
            self.checkout_free(&project)?;
        }
        let restored = self
            .store
            .set_archived(thread, None)?
            .ok_or(ThreadError::NoThread(thread))?;
        self.notify(Notice::ThreadUpdated(Box::new(restored.clone())));
        Ok(restored)
    }

    pub(crate) fn archived(&self) -> Result<Vec<Thread>, ThreadError> {
        Ok(self.store.archived_threads()?)
    }

    /// Stops everything the thread runs, then removes it, its worktree and its branch. A goal's
    /// tasks' threads carry on alone unless `tasks` says to delete them too.
    pub(crate) async fn delete(
        self: &Arc<Self>,
        thread: ThreadId,
        tasks: Option<GoalTasks>,
    ) -> Result<(), ThreadError> {
        let record = self.record(thread)?;
        if record.kind == ThreadKind::Goal {
            for child in self.store.goal_threads(thread)? {
                if tasks == Some(GoalTasks::Delete) {
                    Box::pin(self.delete(child.id, None)).await?;
                } else if let Some(detached) = self.store.detach_from_goal(child.id)? {
                    self.detach_task(child.id)?;
                    self.notify(Notice::ThreadUpdated(Box::new(detached)));
                }
            }
        }
        self.cancel_line_work(thread);
        self.runs.lock().await.remove(&thread);
        self.terminals.close_thread(thread);
        let deleted = self.store.delete_thread(thread)?;
        self.discard_checkout(&record, &deleted.turns).await?;
        self.attachments.remove_thread(thread).await?;

        for task in deleted.tasks {
            self.notify(Notice::TaskRemoved(TaskRef { task }));
        }
        self.notify(Notice::ThreadRemoved(ThreadRef { thread }));
        tracing::info!(%thread, "deleted a thread");
        if let Some(goal) = record.goal
            && let Err(error) = self.settle_goal(goal)
        {
            tracing::warn!(%goal, %error, "couldn't settle the goal after deleting its task");
        }
        // A task that waited on this one may start now.
        self.schedule(record.project);
        Ok(())
    }

    /// Removes what the thread left in the repository. A goal works in the project's own
    /// checkout, so that and its branch stay; only snapshot refs go.
    async fn discard_checkout(
        &self,
        record: &Thread,
        turns: &[ferro_protocol::TurnId],
    ) -> Result<(), ThreadError> {
        let project = self
            .store
            .project(record.project)?
            .ok_or(ThreadError::NoProject(record.project))?;
        // Outside git there's nothing to discard, and what a No project thread made stays.
        if project.default_branch.is_none() {
            return Ok(());
        }
        let refs: Vec<String> = turns
            .iter()
            .flat_map(|turn| {
                [super::TURN_START, super::TURN_END]
                    .map(|edge| format!("{SNAPSHOT_REFS}{turn}/{edge}"))
            })
            .collect();
        let undo = format!("{UNDO_REFS}{}/", record.id);
        let refs = match git::refs_under(&project.path, &undo).await {
            Ok(undo) => refs.into_iter().chain(undo).collect(),
            Err(error) => {
                tracing::warn!(thread = %record.id, %error, "couldn't list the thread's undo refs");
                refs
            }
        };
        if let Err(error) = git::delete_refs(&project.path, &refs).await {
            tracing::warn!(thread = %record.id, %error, "kept the deleted thread's snapshots");
        }
        let own_checkout = record.kind == ThreadKind::Task && record.worktree.path != project.path;
        if own_checkout {
            git::discard_worktree(
                &project.path,
                &record.worktree.path,
                &record.worktree.branch,
            )
            .await;
        }
        Ok(())
    }

    /// Stops every running task of a goal, and the goal's own planning.
    pub(crate) async fn interrupt_goal(&self, goal: ThreadId) -> Result<(), ThreadError> {
        self.record(goal)?;
        self.interrupt(goal).await?;
        for child in self.store.goal_threads(goal)? {
            if child.state == ThreadState::Running {
                self.interrupt(child.id).await?;
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_title_is_trimmed_and_kept_on_one_line() {
        assert_eq!(
            clean_title("  Fix the\n\tlogin   bug ").unwrap(),
            "Fix the login bug"
        );
    }

    #[test]
    fn a_title_must_say_something_and_stay_short() {
        assert!(matches!(clean_title(" \n "), Err(ThreadError::BadTitle(_))));
        assert!(clean_title(&"a".repeat(MAX_TITLE_CHARS)).is_ok());
        assert!(matches!(
            clean_title(&"a".repeat(MAX_TITLE_CHARS + 1)),
            Err(ThreadError::BadTitle(_))
        ));
    }
}
