//! The Board's tasks: made by the user or the Planner, started as threads once nothing blocks
//! them, and done when their change merges.

use std::fmt::Write as _;
use std::sync::Arc;
use std::time::Duration;

use ferro_protocol::{
    Delegate, EditTask, Issue, Line, MadeBy, Millis, MoveTask, NamedAgent, NewTask, Notice,
    Priority, ProjectId, Queue, Stage, Task, TaskFields, TaskId, TaskRef, TaskStatus, Thread,
    ThreadId, ThreadKind, ThreadState, Workflow,
};
use tokio::sync::broadcast::error::RecvError;

use super::title::title;
use super::{Start, ThreadError, Threads};
use crate::stations::forge::GitHub;
use crate::stations::planner::PlannedTask;

/// Tasks of one project whose agents work at once; the rest wait their turn. A task waiting on
/// the user, or on CI, doesn't hold a slot. Kept low because the user's review is the limit.
const SLOTS_PER_PROJECT: usize = 2;
/// How often waiting tasks are looked at again, so a new day under the budget starts them.
const BUDGET_RECHECK: Duration = Duration::from_hours(1);
/// The gap between neighbouring ranks.
const RANK_STEP: i64 = 1024;
/// More blockers than this is a plan gone wrong, not a task.
const MAX_BLOCKERS: usize = 50;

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

    /// Adds the user's task to the Board, last in its project.
    pub(crate) fn create_task(
        self: &Arc<Self>,
        NewTask {
            project,
            fields,
            status,
        }: NewTask,
    ) -> Result<Task, ThreadError> {
        if !matches!(status, TaskStatus::Todo | TaskStatus::Backlog) {
            return Err(ThreadError::BadTask("a new task starts in Todo or Backlog"));
        }
        self.store
            .project(project)?
            .ok_or(ThreadError::NoProject(project))?;
        let tasks = self.store.tasks()?;
        let task = self.new_task(project, fields, status, MadeBy::You, None, &tasks)?;
        check_fields(&task, &tasks)?;
        self.save(&task)?;
        self.schedule(project);
        Ok(task)
    }

    /// Changes what a task asks for, or who does it, while it hasn't started.
    pub(crate) fn edit_task(
        self: &Arc<Self>,
        EditTask { task, fields }: EditTask,
    ) -> Result<Task, ThreadError> {
        let tasks = self.store.tasks()?;
        let old = find(&tasks, task)?;
        if !matches!(
            old.status,
            TaskStatus::Triage | TaskStatus::Backlog | TaskStatus::Todo
        ) {
            return Err(ThreadError::TaskStarted);
        }
        let TaskFields {
            title: name,
            description,
            criteria,
            priority,
            parent,
            blocked_by,
            delegate,
            workflow,
            runtime,
            model,
            effort,
            agent,
        } = fields;
        let edited = Task {
            title: title(&name),
            description,
            criteria,
            priority,
            parent,
            blocked_by,
            delegate,
            workflow,
            runtime,
            model,
            effort,
            agent: agent.filter(|_| delegate == Delegate::Agent),
            updated_at: Millis::now(),
            ..old.clone()
        };
        check_fields(&edited, &tasks)?;
        self.save(&edited)?;
        self.schedule(edited.project);
        Ok(edited)
    }

    /// Puts a task back, or ahead, or closes it. Starting goes through `start_task_now`.
    /// Closing a task stops its agent, and a goal's pieces when it's a goal's task. It waits
    /// out a start in progress, so the start can't undo the status or leave the agent running.
    pub(crate) async fn set_task_status(
        self: &Arc<Self>,
        id: TaskId,
        status: TaskStatus,
    ) -> Result<Task, ThreadError> {
        let _deciding = self.scheduling.lock().await;
        let task = self.store.task(id)?.ok_or(ThreadError::NoTask(id))?;
        let allowed = match status {
            TaskStatus::Backlog | TaskStatus::Todo => task.status != TaskStatus::Started,
            TaskStatus::Done | TaskStatus::Canceled => true,
            TaskStatus::Triage | TaskStatus::Started => false,
        };
        if !allowed {
            return Err(ThreadError::BadTask(
                "a task goes to Backlog or Todo only before it starts, and to Done or Canceled \
                 at any time",
            ));
        }
        let changed = Task {
            status,
            updated_at: Millis::now(),
            ..task
        };
        self.save(&changed)?;
        self.settle_parent(&changed)?;
        if let Some(thread) = changed.thread.filter(|_| status.is_closed()) {
            self.interrupt_goal(thread).await?;
        }
        self.schedule(changed.project);
        Ok(changed)
    }

    /// Places a task just above another, taking that one's priority, or last.
    pub(crate) fn move_task(&self, MoveTask { task, before }: MoveTask) -> Result<(), ThreadError> {
        let tasks = self.store.tasks()?;
        let moving = find(&tasks, task)?.clone();
        let target = before.map(|before| find(&tasks, before)).transpose()?;
        if target.is_some_and(|target| target.project != moving.project) {
            return Err(ThreadError::BadTask("a task moves only within its project"));
        }
        let priority = target.map_or(moving.priority, |target| target.priority);
        let mut order: Vec<Task> = tasks
            .iter()
            .filter(|each| each.project == moving.project && each.id != moving.id)
            .cloned()
            .collect();
        order.sort_by_key(|each| each.rank);
        let at = before
            .and_then(|before| order.iter().position(|each| each.id == before))
            .unwrap_or(order.len());
        order.insert(at, Task { priority, ..moving });
        let now = Millis::now();
        for (rank, each) in (1..).map(|step| step * RANK_STEP).zip(order) {
            let moved = each.id == task;
            if moved || each.rank != rank {
                self.save(&Task {
                    rank,
                    updated_at: now,
                    ..each
                })?;
            }
        }
        Ok(())
    }

    /// Makes the task that stands for a new goal; the Planner's tasks become its children.
    pub(super) fn add_goal_task(
        &self,
        goal: &Thread,
        description: &str,
    ) -> Result<Task, ThreadError> {
        let tasks = self.store.tasks()?;
        let fields = TaskFields {
            title: goal.title.clone(),
            description: description.to_owned(),
            criteria: Vec::new(),
            priority: Priority::None,
            parent: None,
            blocked_by: Vec::new(),
            delegate: Delegate::Agent,
            workflow: Workflow::Ship,
            runtime: goal.runtime,
            model: goal.model.clone(),
            effort: goal.effort,
            agent: None,
        };
        let task = self.new_task(
            goal.project,
            fields,
            TaskStatus::Started,
            MadeBy::You,
            Some(goal.id),
            &tasks,
        )?;
        self.save(&task)?;
        Ok(task)
    }

    /// Swaps the goal's tasks in triage for the Planner's new ones; accepted tasks stay.
    pub(super) fn replace_drafts(
        &self,
        goal: &Thread,
        planned: Vec<PlannedTask>,
        roster: &[NamedAgent],
    ) -> Result<(), ThreadError> {
        let parent = self.goal_task(goal)?;
        for draft in self.store.tasks()? {
            if draft.parent == Some(parent.id) && draft.status == TaskStatus::Triage {
                self.store.delete_task(draft.id)?;
                self.notify(Notice::TaskRemoved(TaskRef { task: draft.id }));
            }
        }
        let mut tasks = self.store.tasks()?;
        let ids: Vec<TaskId> = planned.iter().map(|_| TaskId::new()).collect();
        for (planned, &id) in planned.into_iter().zip(&ids) {
            let agent = planned
                .agent
                .and_then(|name| roster.iter().find(|agent| agent.name == name));
            let fields = TaskFields {
                title: planned.title,
                description: planned.prompt,
                criteria: planned.criteria,
                priority: Priority::None,
                parent: Some(parent.id),
                blocked_by: planned.after.iter().map(|&earlier| ids[earlier]).collect(),
                delegate: Delegate::Agent,
                workflow: Workflow::Ship,
                runtime: agent
                    .and_then(|agent| agent.runtime)
                    .unwrap_or(goal.runtime),
                model: agent
                    .and_then(|agent| agent.model.clone())
                    .or_else(|| goal.model.clone()),
                effort: agent.and_then(|agent| agent.effort).or(goal.effort),
                agent: agent.map(|agent| agent.name.clone()),
            };
            let task = Task {
                id,
                ..self.new_task(
                    goal.project,
                    fields,
                    TaskStatus::Triage,
                    MadeBy::Planner,
                    None,
                    &tasks,
                )?
            };
            self.save(&task)?;
            tasks.push(task);
        }
        Ok(())
    }

    /// The titles of the goal's tasks the user already accepted, which a new plan keeps.
    pub(super) fn kept_titles(&self, goal: &Thread) -> Result<Vec<String>, ThreadError> {
        let parent = self.goal_task(goal)?;
        Ok(self
            .store
            .tasks()?
            .into_iter()
            .filter(|task| task.parent == Some(parent.id) && task.status != TaskStatus::Triage)
            .map(|task| task.title)
            .collect())
    }

    pub(crate) fn approve_task(self: &Arc<Self>, id: TaskId) -> Result<(), ThreadError> {
        let task = self.store.task(id)?.ok_or(ThreadError::NoTask(id))?;
        if task.status == TaskStatus::Triage {
            self.save(&Task {
                status: TaskStatus::Todo,
                updated_at: Millis::now(),
                ..task.clone()
            })?;
        }
        self.settle_parent(&task)?;
        self.schedule(task.project);
        Ok(())
    }

    pub(crate) fn approve_goal(self: &Arc<Self>, goal: ThreadId) -> Result<(), ThreadError> {
        let goal = self.record(goal)?;
        let parent = self.goal_task(&goal)?;
        let now = Millis::now();
        for task in self.store.tasks()? {
            if task.parent == Some(parent.id) && task.status == TaskStatus::Triage {
                self.save(&Task {
                    status: TaskStatus::Todo,
                    updated_at: now,
                    ..task
                })?;
            }
        }
        self.settle_goal(goal.id)?;
        self.schedule(goal.project);
        Ok(())
    }

    /// Deletes a task that hasn't started; its children stay, as tasks of their own.
    pub(crate) fn discard_task(&self, id: TaskId) -> Result<(), ThreadError> {
        let tasks = self.store.tasks()?;
        let task = find(&tasks, id)?;
        if task.status == TaskStatus::Started {
            return Err(ThreadError::TaskStarted);
        }
        for child in tasks.iter().filter(|each| each.parent == Some(id)) {
            self.save(&Task {
                parent: None,
                ..child.clone()
            })?;
        }
        self.store.delete_task(id)?;
        self.notify(Notice::TaskRemoved(TaskRef { task: id }));
        self.settle_parent(task)
    }

    /// Keeps a started task on the Board, on its own, when its goal is deleted.
    pub(super) fn detach_task(&self, thread: ThreadId) -> Result<(), ThreadError> {
        let task = self
            .store
            .tasks()?
            .into_iter()
            .find(|task| task.thread == Some(thread));
        if let Some(task) = task {
            self.save(&Task {
                parent: None,
                updated_at: Millis::now(),
                ..task
            })?;
        }
        Ok(())
    }

    /// A goal needs the user while tasks wait in triage; otherwise it's idle.
    pub(super) fn settle_goal(&self, goal: ThreadId) -> Result<(), ThreadError> {
        let record = self.record(goal)?;
        if record.state == ThreadState::Running {
            return Ok(());
        }
        let parent = self.goal_task(&record)?;
        let triage = self
            .store
            .tasks()?
            .iter()
            .any(|task| task.parent == Some(parent.id) && task.status == TaskStatus::Triage);
        let state = if triage {
            ThreadState::NeedsYou
        } else {
            ThreadState::Idle
        };
        Ok(self.set_state(goal, state)?)
    }

    /// Starts a task now, past the limit on how many run at once, once nothing blocks it.
    pub(crate) async fn start_task_now(self: &Arc<Self>, id: TaskId) -> Result<(), ThreadError> {
        let _deciding = self.scheduling.lock().await;
        let tasks = self.store.tasks()?;
        let task = find(&tasks, id)?;
        if task.status == TaskStatus::Started || task.status.is_closed() {
            return Err(ThreadError::TaskStarted);
        }
        if tasks.iter().any(|each| each.parent == Some(id)) {
            return Err(ThreadError::BadTask(
                "a task with children is done through them; start one of those",
            ));
        }
        if !unblocked(task, &tasks) {
            return Err(ThreadError::Blocked);
        }
        self.start_task(task, &tasks).await
    }

    /// Starts the project's ready tasks, most urgent first, while it has free slots.
    pub(super) fn schedule(self: &Arc<Self>, project: ProjectId) {
        let threads = Arc::clone(self);
        tokio::spawn(async move {
            let _deciding = threads.scheduling.lock().await;
            if let Err(error) = threads.start_ready(project).await {
                tracing::error!(%project, %error, "couldn't start the next tasks");
            }
        });
    }

    /// Looks for tasks to start now (the first tick is immediate), and again whenever a thread
    /// stops: that frees a slot, and a merge can unblock the tasks after it. A new budget, or a
    /// new day under the old one, can let waiting tasks start too.
    pub(crate) fn start_scheduling(self: &Arc<Self>) {
        let mut notices = self.notices.subscribe();
        let threads = Arc::downgrade(self);
        tokio::spawn(async move {
            let mut ticks = tokio::time::interval(BUDGET_RECHECK);
            loop {
                let wake = tokio::select! {
                    notice = notices.recv() => match notice {
                        Ok(Notice::ThreadUpdated(thread))
                            if thread.kind == ThreadKind::Task
                                && thread.state != ThreadState::Running =>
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

    /// Schedules every project with open tasks.
    fn resume_tasks(self: &Arc<Self>) -> rusqlite::Result<()> {
        let mut projects: Vec<ProjectId> = self
            .store
            .tasks()?
            .into_iter()
            .filter(|task| !task.status.is_closed())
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
        self.close_merged(project)?;
        if !self.within_budget()? {
            return Ok(());
        }
        let tasks = self.store.tasks()?;
        let roster = self.roster(project).await?;
        let running = tasks
            .iter()
            .filter(|task| task.project == project && self.in_progress(task))
            .count();
        let mut ready: Vec<&Task> = tasks
            .iter()
            .filter(|task| {
                task.project == project
                    && task.status == TaskStatus::Todo
                    && task.delegate == Delegate::Agent
                    && task
                        .agent
                        .as_ref()
                        .is_none_or(|name| roster.iter().any(|agent| &agent.name == name))
                    && !tasks.iter().any(|each| each.parent == Some(task.id))
                    && unblocked(task, &tasks)
            })
            .collect();
        ready.sort_by_key(|task| (task.priority, task.rank));
        let free = SLOTS_PER_PROJECT.saturating_sub(running);
        for task in ready.into_iter().take(free) {
            self.start_task(task, &tasks).await?;
        }
        Ok(())
    }

    /// Marks the project's tasks whose change merged as done, and goals whose every child is.
    fn close_merged(&self, project: ProjectId) -> Result<(), ThreadError> {
        let now = Millis::now();
        for task in self.store.tasks()? {
            if task.project == project && task.status == TaskStatus::Started && self.merged(&task) {
                let done = Task {
                    status: TaskStatus::Done,
                    updated_at: now,
                    ..task
                };
                self.save(&done)?;
                self.settle_parent(&done)?;
            }
        }
        Ok(())
    }

    /// A goal whose children are all closed, at least one of them done, is done too.
    fn settle_parent(&self, task: &Task) -> Result<(), ThreadError> {
        let Some(parent) = task.parent else {
            return Ok(());
        };
        let tasks = self.store.tasks()?;
        let Some(goal) = tasks.iter().find(|each| each.id == parent) else {
            return Ok(());
        };
        let children: Vec<&Task> = tasks
            .iter()
            .filter(|each| each.parent == Some(parent))
            .collect();
        let finished = children.iter().all(|child| child.status.is_closed())
            && children
                .iter()
                .any(|child| child.status == TaskStatus::Done);
        if finished && !goal.status.is_closed() {
            self.save(&Task {
                status: TaskStatus::Done,
                updated_at: Millis::now(),
                ..goal.clone()
            })?;
        }
        if let Some(thread) = goal.thread
            && self
                .store
                .thread(thread)?
                .is_some_and(|goal| goal.kind == ThreadKind::Goal)
        {
            self.settle_goal(thread)?;
        }
        Ok(())
    }

    async fn start_task(self: &Arc<Self>, task: &Task, tasks: &[Task]) -> Result<(), ThreadError> {
        let project = self
            .store
            .project(task.project)?
            .ok_or(ThreadError::NoProject(task.project))?;
        if !project.path.is_dir() {
            return Err(ThreadError::FolderMissing);
        }
        // A goal's tasks branch from where the goal aims; the rest from the default branch.
        let goal = task
            .parent
            .and_then(|parent| tasks.iter().find(|each| each.id == parent))
            .and_then(|parent| parent.thread)
            .and_then(|thread| self.store.thread(thread).ok().flatten())
            .filter(|thread| thread.kind == ThreadKind::Goal);
        let target = match (&goal, project.default_branch.as_deref()) {
            (Some(goal), _) => goal.worktree.target.clone(),
            (None, Some(default)) => default.to_owned(),
            (None, None) => return Err(ThreadError::PlainFolder),
        };
        if let Some(name) = &task.agent {
            self.named_agent(project.id, name).await?;
        }
        let id = ThreadId::new();
        let worktree = self
            .new_worktree(&project, id, &target, Start::Fresh)
            .await?;
        let now = Millis::now();
        let thread = Thread {
            id,
            project: project.id,
            title: task.title.clone(),
            kind: ThreadKind::Task,
            goal: goal.map(|goal| goal.id),
            runtime: task.runtime,
            model: task.model.clone(),
            effort: task.effort,
            state: ThreadState::Running,
            worktree,
            line: Some(Line::new(task.workflow)),
            created_at: now,
            updated_at: now,
            archived_at: None,
            pinned_at: None,
            asks: None,
            queue: Queue::default(),
            agent: task.agent.clone(),
        };
        self.store.insert_thread(&thread)?;
        self.notify(Notice::ThreadUpdated(Box::new(thread)));
        self.save(&Task {
            status: TaskStatus::Started,
            thread: Some(id),
            updated_at: now,
            ..task.clone()
        })?;
        tracing::info!(task = %task.id, thread = %id, "started a task");
        self.send(id, task_prompt(task), Vec::new()).await
    }

    /// The task that stands for a goal thread, made now for a goal that has none.
    fn goal_task(&self, goal: &Thread) -> Result<Task, ThreadError> {
        match self
            .store
            .tasks()?
            .into_iter()
            .find(|task| task.thread == Some(goal.id))
        {
            Some(task) => Ok(task),
            None => self.add_goal_task(goal, ""),
        }
    }

    /// A task with the project's next number, ranked last.
    pub(super) fn new_task(
        &self,
        project: ProjectId,
        TaskFields {
            title: name,
            description,
            criteria,
            priority,
            parent,
            blocked_by,
            delegate,
            workflow,
            runtime,
            model,
            effort,
            agent,
        }: TaskFields,
        status: TaskStatus,
        made_by: MadeBy,
        thread: Option<ThreadId>,
        tasks: &[Task],
    ) -> Result<Task, ThreadError> {
        let mine = || tasks.iter().filter(|task| task.project == project);
        let last_rank = mine().map(|task| task.rank).max().unwrap_or(0);
        // A plan being written holds tasks the store hasn't seen yet.
        let last_number = mine().map(|task| task.number).max().unwrap_or(0);
        let now = Millis::now();
        Ok(Task {
            id: TaskId::new(),
            project,
            number: self.store.next_task_number(project)?.max(last_number + 1),
            title: title(&name),
            description,
            criteria,
            priority,
            parent,
            blocked_by,
            status,
            delegate,
            workflow,
            runtime,
            model,
            effort,
            made_by,
            rank: last_rank + RANK_STEP,
            thread,
            source: None,
            agent: agent.filter(|_| delegate == Delegate::Agent),
            created_at: now,
            updated_at: now,
        })
    }

    pub(super) fn save(&self, task: &Task) -> Result<(), ThreadError> {
        self.store.save_task(task)?;
        self.notify(Notice::TaskUpdated(task.clone()));
        Ok(())
    }

    /// A started task whose agent, or Ferro on its behalf, is at work.
    fn in_progress(&self, task: &Task) -> bool {
        task.status == TaskStatus::Started
            && self
                .thread_of(task)
                .is_some_and(|thread| thread.state == ThreadState::Running)
    }

    fn merged(&self, task: &Task) -> bool {
        self.thread_of(task)
            .filter(|thread| thread.kind == ThreadKind::Task)
            .and_then(|thread| thread.line)
            .is_some_and(|line| line.stage == Stage::Done)
    }

    fn thread_of(&self, task: &Task) -> Option<Thread> {
        task.thread
            .and_then(|thread| self.store.thread(thread).ok().flatten())
    }
}

fn find(tasks: &[Task], id: TaskId) -> Result<&Task, ThreadError> {
    tasks
        .iter()
        .find(|task| task.id == id)
        .ok_or(ThreadError::NoTask(id))
}

/// Whether every task this one waits for is closed; a deleted blocker no longer counts.
fn unblocked(task: &Task, tasks: &[Task]) -> bool {
    task.blocked_by.iter().all(|blocker| {
        tasks
            .iter()
            .find(|each| each.id == *blocker)
            .is_none_or(|blocker| blocker.status.is_closed())
    })
}

/// Refuses a parent or blockers that would make the Board lie: another project's task, a
/// parent that is itself a child, or a task that waits on itself through others.
fn check_fields(task: &Task, tasks: &[Task]) -> Result<(), ThreadError> {
    let other = |id: TaskId| {
        tasks
            .iter()
            .find(|each| each.id == id && each.id != task.id)
    };
    if let Some(parent) = task.parent {
        let parent = other(parent).ok_or(ThreadError::BadTask("its parent isn't on the Board"))?;
        if parent.project != task.project {
            return Err(ThreadError::BadTask("its parent is in another project"));
        }
        if parent.parent.is_some() {
            return Err(ThreadError::BadTask(
                "its parent is a piece of another task",
            ));
        }
        if tasks.iter().any(|each| each.parent == Some(task.id)) {
            return Err(ThreadError::BadTask(
                "a task with pieces of its own can't have a parent",
            ));
        }
    }
    if task.blocked_by.len() > MAX_BLOCKERS {
        return Err(ThreadError::BadTask("a task waits for at most 50 others"));
    }
    for &blocker in &task.blocked_by {
        let blocker = other(blocker).ok_or(ThreadError::BadTask(
            "it waits for a task that isn't on the Board",
        ))?;
        if blocker.project != task.project {
            return Err(ThreadError::BadTask(
                "it waits for a task in another project",
            ));
        }
    }
    if waits_on(task.id, &task.blocked_by, tasks) {
        return Err(ThreadError::BadTask(
            "it would wait for itself through the tasks it waits for",
        ));
    }
    Ok(())
}

/// Whether following `blockers`, and theirs in turn, ever comes back to `start`.
fn waits_on(start: TaskId, blockers: &[TaskId], tasks: &[Task]) -> bool {
    let mut seen = Vec::new();
    let mut next = blockers.to_vec();
    while let Some(id) = next.pop() {
        if id == start {
            return true;
        }
        if seen.contains(&id) {
            continue;
        }
        seen.push(id);
        if let Some(task) = tasks.iter().find(|task| task.id == id) {
            next.extend(&task.blocked_by);
        }
    }
    false
}

/// What a task's thread is asked: the task, then what the Reviewer will check.
fn task_prompt(task: &Task) -> String {
    let mut prompt = format!("{}\n\n{}", task.title, task.description);
    if !task.criteria.is_empty() {
        prompt.push_str("\n\nDone when:");
        for criterion in &task.criteria {
            let _ = write!(prompt, "\n- {criterion}");
        }
    }
    prompt
}

#[cfg(test)]
mod tests {
    use ferro_protocol::Runtime;

    use super::*;

    fn task(number: u32, blocked_by: Vec<TaskId>) -> Task {
        Task {
            id: TaskId::new(),
            project: ProjectId::new(),
            number,
            title: format!("Task {number}"),
            description: String::new(),
            criteria: Vec::new(),
            priority: Priority::None,
            parent: None,
            blocked_by,
            status: TaskStatus::Todo,
            delegate: Delegate::Agent,
            workflow: Workflow::Ship,
            runtime: Runtime::Claude,
            model: None,
            effort: None,
            made_by: MadeBy::You,
            rank: 0,
            thread: None,
            source: None,
            agent: None,
            created_at: Millis(0),
            updated_at: Millis(0),
        }
    }

    #[test]
    fn a_chain_back_to_the_task_is_a_loop() {
        let first = task(1, Vec::new());
        let second = task(2, vec![first.id]);
        let tasks = vec![first.clone(), second.clone()];
        assert!(waits_on(first.id, &[second.id], &tasks));
        assert!(!waits_on(second.id, &[first.id], &tasks));
    }

    #[test]
    fn only_closed_or_missing_blockers_let_a_task_start() {
        let mut blocker = task(1, Vec::new());
        let waiting = task(2, vec![blocker.id]);
        assert!(!unblocked(&waiting, &[blocker.clone(), waiting.clone()]));
        blocker.status = TaskStatus::Canceled;
        assert!(unblocked(&waiting, &[blocker, waiting.clone()]));
        assert!(unblocked(&waiting, std::slice::from_ref(&waiting)));
    }
}
