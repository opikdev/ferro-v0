//! The messages a user lines up while a thread works. They go out one at a time as the thread
//! frees up, and wait after a stop or a failure until the user resumes them.

use std::sync::Arc;

use ferro_protocol::{
    Attachment, AttachmentId, EventBody, PromptId, Queue, QueuedPrompt, SendMode, ThreadId,
    ThreadState,
};

use super::{ThreadError, Threads};
use crate::attachments::with_attachments;

/// How the work ahead of the queue ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum WorkEnded {
    Finished,
    /// The user stopped it, or it failed.
    Stopped,
}

impl Threads {
    /// Sends the user's message, or queues or steers it as `mode` says.
    pub(crate) async fn send_with(
        self: &Arc<Self>,
        thread: ThreadId,
        prompt: String,
        mode: SendMode,
        attachments: &[AttachmentId],
    ) -> Result<(), ThreadError> {
        let attachments = self.attachments.adopt(thread, attachments).await?;
        match mode {
            SendMode::Now => self.send(thread, prompt, attachments).await,
            SendMode::Queue => self.queue(thread, prompt, attachments).await,
            SendMode::Steer => self.steer(thread, prompt, attachments).await,
        }
    }

    async fn queue(
        self: &Arc<Self>,
        thread: ThreadId,
        prompt: String,
        attachments: Vec<Attachment>,
    ) -> Result<(), ThreadError> {
        let _queues = self.queues.lock().await;
        let record = self.record(thread)?;
        if record.archived_at.is_some() {
            return Err(ThreadError::Archived);
        }
        // The work it would wait for may have ended on the way.
        let free = record.queue.prompts.is_empty() && !self.is_busy(thread).await;
        if free {
            return self.send(thread, prompt, attachments).await;
        }
        self.write_queue(thread, |queue| {
            queue.prompts.push(QueuedPrompt {
                id: PromptId::new(),
                prompt,
                attachments,
            });
            Ok(())
        })
    }

    async fn steer(
        self: &Arc<Self>,
        thread: ThreadId,
        prompt: String,
        attachments: Vec<Attachment>,
    ) -> Result<(), ThreadError> {
        let mut runs = self.runs.lock().await;
        let Some(run) = runs.get_mut(&thread) else {
            drop(runs);
            return self.queue(thread, prompt, attachments).await;
        };
        let Some(turn) = run.turn.as_ref().map(|turn| turn.id) else {
            drop(runs);
            return self.queue(thread, prompt, attachments).await;
        };
        run.session
            .steer(&with_attachments(&prompt, &attachments))?;
        self.append(
            thread,
            EventBody::Steered {
                turn,
                prompt,
                attachments,
            },
        )?;
        Ok(())
    }

    pub(crate) async fn edit_queued(
        &self,
        thread: ThreadId,
        id: PromptId,
        prompt: String,
    ) -> Result<(), ThreadError> {
        let _queues = self.queues.lock().await;
        self.write_queue(thread, |queue| {
            let queued = queue
                .prompts
                .iter_mut()
                .find(|queued| queued.id == id)
                .ok_or(ThreadError::NotQueued)?;
            queued.prompt = prompt;
            Ok(())
        })
    }

    pub(crate) async fn remove_queued(
        &self,
        thread: ThreadId,
        id: PromptId,
    ) -> Result<(), ThreadError> {
        let _queues = self.queues.lock().await;
        self.write_queue(thread, |queue| take(queue, id).map(drop))
    }

    /// Gives the message to the running turn if the agent can take one, else stops the work and
    /// sends it next.
    pub(crate) async fn send_queued_now(
        self: &Arc<Self>,
        thread: ThreadId,
        id: PromptId,
    ) -> Result<(), ThreadError> {
        let record = self.record(thread)?;
        let turn_running = self
            .runs
            .lock()
            .await
            .get(&thread)
            .is_some_and(|run| run.turn.is_some());
        let guard = self.queues.lock().await;
        if turn_running && ferro_agents::steers(record.provider) {
            let queued = self.write_queue(thread, |queue| take(queue, id))?;
            drop(guard);
            return self.steer(thread, queued.prompt, queued.attachments).await;
        }
        self.write_queue(thread, |queue| {
            let queued = take(queue, id)?;
            queue.prompts.insert(0, queued);
            queue.paused = false;
            Ok(())
        })?;
        drop(guard);
        if self.is_busy(thread).await {
            self.stop_then_send
                .lock()
                .expect("lock poisoned")
                .insert(thread);
            self.interrupt(thread).await
        } else {
            self.send_queued(thread).await
        }
    }

    pub(crate) async fn resume_queue(
        self: &Arc<Self>,
        thread: ThreadId,
    ) -> Result<(), ThreadError> {
        {
            let _queues = self.queues.lock().await;
            self.write_queue(thread, |queue| {
                queue.paused = false;
                Ok(())
            })?;
        }
        self.send_queued(thread).await
    }

    /// Goes on with the queue once a turn or the line's work ends: the next message goes out, or
    /// the queue waits when the work was stopped or failed.
    pub(super) fn after_work(self: &Arc<Self>, thread: ThreadId, ended: WorkEnded) {
        let threads = Arc::clone(self);
        tokio::spawn(async move {
            let asked = threads
                .stop_then_send
                .lock()
                .expect("lock poisoned")
                .remove(&thread);
            let outcome = if ended == WorkEnded::Finished || asked {
                threads.send_queued(thread).await
            } else {
                threads.pause_queue(thread).await
            };
            if let Err(error) = outcome {
                tracing::error!(%thread, %error, "couldn't go on with the queue");
            }
        });
    }

    /// Holds the queues a previous daemon left, whose work went with it. No client is
    /// connected yet, so none is told.
    pub(super) fn hold_queues(&self) -> rusqlite::Result<()> {
        for thread in self.store.threads()? {
            if !thread.queue.prompts.is_empty() && !thread.queue.paused {
                let queue = Queue {
                    paused: true,
                    ..thread.queue
                };
                self.store.set_queue(thread.id, &queue)?;
            }
        }
        Ok(())
    }

    async fn pause_queue(&self, thread: ThreadId) -> Result<(), ThreadError> {
        let _queues = self.queues.lock().await;
        self.write_queue(thread, |queue| {
            queue.paused = true;
            Ok(())
        })
    }

    /// Sends the next queued message if the thread is free for it.
    async fn send_queued(self: &Arc<Self>, thread: ThreadId) -> Result<(), ThreadError> {
        let _queues = self.queues.lock().await;
        let Some(record) = self.store.thread(thread)? else {
            return Ok(());
        };
        let free = !record.queue.paused
            && record.archived_at.is_none()
            && record.state == ThreadState::Idle
            && !self.is_busy(thread).await;
        let Some(next) = record.queue.prompts.first().filter(|_| free).cloned() else {
            return Ok(());
        };
        self.write_queue(thread, |queue| take(queue, next.id).map(drop))?;
        let sent = self
            .send(thread, next.prompt.clone(), next.attachments.clone())
            .await;
        if let Err(error) = sent {
            self.write_queue(thread, |queue| {
                queue.prompts.insert(0, next);
                queue.paused = true;
                Ok(())
            })?;
            return Err(error);
        }
        Ok(())
    }

    /// Changes the thread's queue and tells clients. Callers hold `queues`, so two changes can't
    /// interleave.
    fn write_queue<R>(
        &self,
        thread: ThreadId,
        change: impl FnOnce(&mut Queue) -> Result<R, ThreadError>,
    ) -> Result<R, ThreadError> {
        let before = self.record(thread)?.queue;
        let mut queue = before.clone();
        let result = change(&mut queue)?;
        // An empty queue has nothing to hold.
        queue.paused &= !queue.prompts.is_empty();
        if queue != before
            && let Some(updated) = self.store.set_queue(thread, &queue)?
        {
            self.notify(ferro_protocol::Notice::ThreadUpdated(Box::new(updated)));
        }
        Ok(result)
    }
}

fn take(queue: &mut Queue, id: PromptId) -> Result<QueuedPrompt, ThreadError> {
    let index = queue
        .prompts
        .iter()
        .position(|queued| queued.id == id)
        .ok_or(ThreadError::NotQueued)?;
    Ok(queue.prompts.remove(index))
}
