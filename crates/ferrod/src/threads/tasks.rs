//! A goal's tasks: drafts the user approves, started as threads once their blockers merge.

use std::fmt::Write as _;
use std::sync::Arc;
use std::time::Duration;

use ferro_protocol::{
    Issue, Line, Millis, Notice, ProjectId, Queue, Stage, Task, TaskId, TaskRef, TaskState, Thread,
    ThreadId, ThreadKind, ThreadState, Workflow,
};
use tokio::sync::broadcast::error::RecvError;

use super::title::title;
use super::{Start, ThreadError, Threads};
use crate::stations::forge::GitHub;
use crate::stations::planner::PlannedTask;

/// Tasks of one project whose agents work at once; the rest wait their turn. A task waiting on
/// the user, or on CI, doesn't hold a slot.
const SLOTS_PER_PROJECT: usize = 2;
/// How often waiting tasks are looked at again, so a new day under the budget starts them.
const BUDGET_RECHECK: Duration = Duration::from_hours(1);

/// What makes the scheduler look again.
enum Wake {
    Project(ProjectId),
    All,
}

impl Threads {
    pub(crate) fn tasks(&self) -> Result<Vec<Task>, ThreadError> {
        Ok(self.store.tasks()?)
    }

    /// The project's open GitHub issues; none when it isn't on GitHub.
    pub(crate) async fn issues(&self, project: ProjectId) -> Result<Vec<Issue>, ThreadError> {
        let project = self
            .store
            .project(project)?
            .ok_or(ThreadError::NoProject(project))?;
        match GitHub::detect(&project.path, self.forge.gh.as_deref()).await {
            Some(github) => Ok(github.issues(&project.path).await?),
            None => Ok(Vec::new()),
        }
    }

    /// Swaps the goal's drafts for the Planner's new ones; approved and started tasks stay.
    pub(super) fn replace_drafts(
        &self,
        goal: &Thread,
        planned: Vec<PlannedTask>,
    ) -> Result<(), ThreadError> {
        for draft in self.store.tasks()? {
            if draft.goal == goal.id && draft.state == TaskState::Draft {
                self.store.delete_task(draft.id)?;
                self.notify(Notice::TaskRemoved(TaskRef { task: draft.id }));
            }
        }
        let ids: Vec<TaskId> = planned.iter().map(|_| TaskId::new()).collect();
        let now = Millis::now();
        for (planned, &id) in planned.into_iter().zip(&ids) {
            let task = Task {
                id,
                goal: goal.id,
                project: goal.project,
                title: title(&planned.title),
                prompt: planned.prompt,
                criteria: planned.criteria,
                blocked_by: planned.after.iter().map(|&earlier| ids[earlier]).collect(),
                state: TaskState::Draft,
                thread: None,
                created_at: now,
            };
            self.store.insert_task(&task)?;
            self.notify(Notice::TaskUpdated(task));
        }
        Ok(())
    }

    pub(crate) fn approve_task(self: &Arc<Self>, id: TaskId) -> Result<(), ThreadError> {
        let task = self.store.task(id)?.ok_or(ThreadError::NoTask(id))?;
        if task.state == TaskState::Draft {
            self.set_task(id, TaskState::Approved, None)?;
        }
        self.settle_goal(task.goal)?;
        self.schedule(task.project);
        Ok(())
    }

    pub(crate) fn approve_goal(self: &Arc<Self>, goal: ThreadId) -> Result<(), ThreadError> {
        let goal = self.record(goal)?;
        for task in self.store.tasks()? {
            if task.goal == goal.id && task.state == TaskState::Draft {
                self.set_task(task.id, TaskState::Approved, None)?;
            }
        }
        self.settle_goal(goal.id)?;
        self.schedule(goal.project);
        Ok(())
    }

    pub(crate) fn discard_task(&self, id: TaskId) -> Result<(), ThreadError> {
        let task = self.store.task(id)?.ok_or(ThreadError::NoTask(id))?;
        if task.state == TaskState::Started {
            return Err(ThreadError::TaskStarted);
        }
        self.store.delete_task(id)?;
        self.notify(Notice::TaskRemoved(TaskRef { task: id }));
        self.settle_goal(task.goal)
    }

    /// A goal needs the user while drafts wait for their approval; otherwise it's idle.
    pub(super) fn settle_goal(&self, goal: ThreadId) -> Result<(), ThreadError> {
        if self.record(goal)?.state == ThreadState::Running {
            return Ok(());
        }
        let drafts = self
            .store
            .tasks()?
            .iter()
            .any(|task| task.goal == goal && task.state == TaskState::Draft);
        let state = if drafts {
            ThreadState::NeedsYou
        } else {
            ThreadState::Idle
        };
        Ok(self.set_state(goal, state)?)
    }

    /// Starts a task now, past the limit on how many run at once, once nothing blocks it.
    pub(crate) async fn start_task_now(self: &Arc<Self>, id: TaskId) -> Result<(), ThreadError> {
        let _deciding = self.scheduling.lock().await;
        let task = self.store.task(id)?.ok_or(ThreadError::NoTask(id))?;
        if task.state == TaskState::Started {
            return Err(ThreadError::TaskStarted);
        }
        if !self.unblocked(&task, &self.store.tasks()?) {
            return Err(ThreadError::Blocked);
        }
        self.start_task(&task).await
    }

    /// Starts the project's approved tasks that nothing blocks, while it has free slots.
    pub(super) fn schedule(self: &Arc<Self>, project: ProjectId) {
        let threads = Arc::clone(self);
        tokio::spawn(async move {
            let _deciding = threads.scheduling.lock().await;
            if let Err(error) = threads.start_ready(project).await {
                tracing::error!(%project, %error, "couldn't start the next tasks");
            }
        });
    }

    /// Starts waiting tasks now (the first tick is immediate), and again whenever a task's agent stops: that frees a slot, and
    /// a merge can unblock the tasks after it. A new budget, or a new day under the old one, can
    /// let waiting tasks start too.
    pub(crate) fn start_scheduling(self: &Arc<Self>) {
        let mut notices = self.notices.subscribe();
        let threads = Arc::downgrade(self);
        tokio::spawn(async move {
            let mut ticks = tokio::time::interval(BUDGET_RECHECK);
            loop {
                let wake = tokio::select! {
                    notice = notices.recv() => match notice {
                        Ok(Notice::ThreadUpdated(thread))
                            if thread.goal.is_some() && thread.state != ThreadState::Running =>
                        {
                            Wake::Project(thread.project)
                        }
                        Ok(Notice::SettingsUpdated(_)) | Err(RecvError::Lagged(_)) => Wake::All,
                        Ok(_) => continue,
                        Err(RecvError::Closed) => return,
                    },
                    _ = ticks.tick() => Wake::All,
                };
                let Some(threads) = threads.upgrade() else {
                    return;
                };
                match wake {
                    Wake::Project(project) => threads.schedule(project),
                    Wake::All => {
                        if let Err(error) = threads.resume_tasks() {
                            tracing::error!(%error, "couldn't look for tasks to start");
                        }
                    }
                }
            }
        });
    }

    /// Schedules every project with tasks waiting.
    fn resume_tasks(self: &Arc<Self>) -> rusqlite::Result<()> {
        let mut projects: Vec<ProjectId> = self
            .store
            .tasks()?
            .into_iter()
            .filter(|task| task.state == TaskState::Approved)
            .map(|task| task.project)
            .collect();
        projects.sort_unstable();
        projects.dedup();
        for project in projects {
            self.schedule(project);
        }
        Ok(())
    }

    async fn start_ready(self: &Arc<Self>, project: ProjectId) -> Result<(), ThreadError> {
        if !self.within_budget()? {
            return Ok(());
        }
        let tasks = self.store.tasks()?;
        let mut running = tasks
            .iter()
            .filter(|task| task.project == project && self.in_progress(task))
            .count();
        for task in &tasks {
            if running >= SLOTS_PER_PROJECT {
                break;
            }
            if task.project == project
                && task.state == TaskState::Approved
                && self.unblocked(task, &tasks)
            {
                self.start_task(task).await?;
                running += 1;
            }
        }
        Ok(())
    }

    async fn start_task(self: &Arc<Self>, task: &Task) -> Result<(), ThreadError> {
        let goal = self.record(task.goal)?;
        let project = self
            .store
            .project(task.project)?
            .ok_or(ThreadError::NoProject(task.project))?;
        let id = ThreadId::new();
        let worktree = self
            .new_worktree(&project, id, &goal.worktree.target, Start::Fresh)
            .await?;
        let now = Millis::now();
        let thread = Thread {
            id,
            project: project.id,
            title: task.title.clone(),
            kind: ThreadKind::Task,
            goal: Some(goal.id),
            runtime: goal.runtime,
            model: goal.model.clone(),
            effort: goal.effort,
            state: ThreadState::Running,
            worktree,
            line: Some(Line::new(Workflow::Ship)),
            created_at: now,
            updated_at: now,
            archived_at: None,
            pinned_at: None,
            asks: None,
            queue: Queue::default(),
        };
        self.store.insert_thread(&thread)?;
        self.notify(Notice::ThreadUpdated(Box::new(thread)));
        self.set_task(task.id, TaskState::Started, Some(id))?;
        tracing::info!(task = %task.id, thread = %id, "started a task");
        self.send(id, task_prompt(task), Vec::new()).await
    }

    /// Whether every task this one waits for has merged; a discarded blocker no longer counts.
    fn unblocked(&self, task: &Task, tasks: &[Task]) -> bool {
        task.blocked_by.iter().all(|blocker| {
            tasks
                .iter()
                .find(|each| each.id == *blocker)
                .is_none_or(|blocker| self.merged(blocker))
        })
    }

    /// A started task whose agent, or Ferro on its behalf, is at work.
    fn in_progress(&self, task: &Task) -> bool {
        task.state == TaskState::Started
            && self
                .thread_of(task)
                .is_some_and(|thread| thread.state == ThreadState::Running)
    }

    fn merged(&self, task: &Task) -> bool {
        self.thread_of(task)
            .and_then(|thread| thread.line)
            .is_some_and(|line| line.stage == Stage::Done)
    }

    fn thread_of(&self, task: &Task) -> Option<Thread> {
        task.thread
            .and_then(|thread| self.store.thread(thread).ok().flatten())
    }

    fn set_task(
        &self,
        id: TaskId,
        state: TaskState,
        thread: Option<ThreadId>,
    ) -> Result<(), ThreadError> {
        if let Some(task) = self.store.set_task_state(id, state, thread)? {
            self.notify(Notice::TaskUpdated(task));
        }
        Ok(())
    }
}

/// What a task's thread is asked: the task, then what the Reviewer will check.
fn task_prompt(task: &Task) -> String {
    let mut prompt = format!("{}\n\n{}", task.title, task.prompt);
    if !task.criteria.is_empty() {
        prompt.push_str("\n\nDone when:");
        for criterion in &task.criteria {
            let _ = write!(prompt, "\n- {criterion}");
        }
    }
    prompt
}
