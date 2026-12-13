mod agent_tools;
mod agents;
mod config;
mod fork;
mod goals;
mod line;
mod manage;
mod naming;
mod projects;
mod queue;
mod review;
mod rewind;
pub(crate) mod scratch;
mod settings;
mod tasks;
mod title;

use std::collections::hash_map::Entry;
use std::collections::{HashMap, HashSet};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use ferro_agents::{AgentEvent, Mode, Session, SessionError, SessionParams};
use ferro_protocol::{
    Access, AgentRequest, Answer, Ask, Attachment, CheckResult, CreateThread, Effort, EventBody,
    FileContent, Item, ItemDelta, ItemKind, ItemStatus, Line, Millis, Notice, ProjectId,
    PromptSource, Provider, ProviderInfo, Queue, RpcError, SetupOutput, Stage, TaskId, Thread,
    ThreadEvent, ThreadId, ThreadKind, ThreadState, TurnId, TurnStatus, WorkIn, Worktree,
    WorktreeFile,
};
use tokio::sync::{Mutex, broadcast, mpsc, watch};
use tokio_util::sync::CancellationToken;

use self::agent_tools::{AgentTools, ToolToken};
pub(crate) use self::line::ForgeOptions;
use self::queue::WorkEnded;
use self::title::title;
use crate::attachments::{AttachmentError, Attachments, STAGED_KEPT, with_attachments};
use crate::files::{self, FileError};
use crate::git::{self, GitError};
use crate::home::Home;
use crate::lifecycle::{Activity, Counter, Hold};
use crate::project_config::{self, ConfigError, OwnCommands};
use crate::providers::{NotInstalled, Providers};
use crate::stations::checks;
use crate::stations::forge::ForgeError;
use crate::stations::planner::PlanError;
use crate::stations::review::ReviewError;
use crate::store::{Store, StoredProject};
use crate::terminals::Terminals;

pub(crate) const BRANCH_PREFIX: &str = "ferro/";
/// Enough of a thread's id to name its branch and folder without clashing.
const SHORT_ID_CHARS: usize = 8;
/// What the setup command is called where its result shows.
const SETUP_CHECK: &str = "setup";
/// A running setup's latest line is sent at most this often; the rest scroll by unseen.
const SETUP_OUTPUT_EVERY: Duration = Duration::from_millis(250);
/// Told to the agent when the user skipped the worktree's setup.
const SETUP_SKIPPED_NOTE: &str = "The project's setup command didn't run in this worktree: the user skipped it. Dependencies may be missing.";
const STOPPED: &str = "Ferro stopped while this was running.";
/// Where each turn's snapshot commits are kept, as `<turn>/start` and `<turn>/end`.
pub(super) const SNAPSHOT_REFS: &str = "refs/ferro/turns/";
pub(super) const TURN_START: &str = "start";
pub(super) const TURN_END: &str = "end";
/// What an agent on a line needs to know: Ferro checks and ships its work.
const LINE_NOTE: &str = "When you finish, Ferro runs the project's checks, has the change \
                         reviewed, and commits and ships it. Don't commit, push or open a pull \
                         request yourself.";

#[derive(Debug, thiserror::Error)]
pub(crate) enum ThreadError {
    #[error("there's no project {0}")]
    NoProject(ProjectId),
    #[error("there's no thread {0}")]
    NoThread(ThreadId),
    #[error("the thread is already running")]
    Busy,
    #[error("only an agent Ferro runs can use this, and only while its session lasts")]
    NotAnAgent,
    #[error("there's no task {0} in this project; search tasks to find one")]
    NoSuchTask(String),
    #[error("this run has filed enough follow-ups; mention the rest in your reply instead")]
    FiledEnough,
    #[error("there's no agent named {0} for this project")]
    NoSuchAgent(String),
    #[error("there's already an agent named {0} there")]
    AgentNameTaken(String),
    #[error("{0}")]
    BadAgent(&'static str),
    #[error("that message is no longer queued")]
    NotQueued,
    #[error("the thread has no workflow")]
    NoLine,
    #[error("the thread is archived; restore it first")]
    Archived,
    #[error("the thread is still working or waiting for you; stop it or answer it first")]
    NotArchivable,
    #[error("a title needs 1 to {0} characters")]
    BadTitle(usize),
    #[error("there's no task {0}")]
    NoTask(TaskId),
    #[error("the task has already started")]
    TaskStarted,
    #[error("the task waits for others to finish first")]
    Blocked,
    #[error("{0}")]
    BadTask(&'static str),
    #[error(transparent)]
    Plan(#[from] PlanError),
    #[error("the thread isn't ready to {0}")]
    NotReady(&'static str),
    #[error("You stopped it.")]
    LineStopped,
    #[error("{0}")]
    OutOfRounds(String),
    #[error(
        "This thread reached its budget, so Ferro stopped here. Send a message to carry on, or \
         raise the budget in Settings."
    )]
    ThreadOverBudget,
    #[error("{0}")]
    BadSettings(&'static str),
    #[error(transparent)]
    Config(#[from] ConfigError),
    #[error(
        "Today's budget is spent, so Ferro stopped here. Send a message to carry on, or raise \
         the budget in Settings."
    )]
    OverBudget,
    #[error("the branch has no changes to ship")]
    NothingToShip,
    #[error("Ferro can't reach GitHub: sign in with `gh auth login`")]
    NoForge,
    #[error(transparent)]
    Forge(#[from] ForgeError),
    #[error(transparent)]
    Review(#[from] ReviewError),
    #[error(transparent)]
    BranchName(#[from] git::BranchNameError),
    #[error("“{0}” is already working in the checkout; archive it, or use a new worktree")]
    CheckoutTaken(String),
    #[error("the checkout has uncommitted changes; commit or stash them before switching to {0}")]
    CheckoutDirty(String),
    #[error("a thread in the checkout has no workflow; use a new worktree for one")]
    CheckoutLine,
    #[error(
        "the project isn't a git repository, so a thread works in its folder, with no branch, \
         workflow or goal"
    )]
    PlainFolder,
    #[error("“{0}” is already working in the folder; archive it first")]
    FolderTaken(String),
    #[error("{0} isn't a folder")]
    NotAFolder(PathBuf),
    #[error("{0}")]
    BadProject(&'static str),
    #[error("that folder holds a different repository")]
    NotSameRepository,
    #[error("that folder is already the project {0}")]
    AlreadyAProject(String),
    #[error("there's already a folder named {0} there")]
    FolderExists(String),
    #[error("the project's folder isn't there; locate it or remove the project")]
    FolderMissing,
    #[error(transparent)]
    Clone(#[from] crate::clone::CloneError),
    #[error(transparent)]
    Attachment(#[from] AttachmentError),
    #[error("{} couldn't list its commands: {problem}", .provider.name())]
    NoCommands { provider: Provider, problem: String },
    #[error("the agent isn't waiting on that request")]
    NotWaiting,
    #[error("Ferro has no record of what that turn changed")]
    NoSnapshot,
    #[error("there's no commit {0} on the thread's branch")]
    NoCommit(String),
    #[error("{0} has no uncommitted change to put back")]
    NothingToRevert(String),
    #[error("{0} is too big to show whole")]
    TooBig(String),
    #[error("the thread can't be rewound: {0}")]
    NotRewindable(&'static str),
    #[error("the thread can't be forked: {0}")]
    NotForkable(&'static str),
    #[error(transparent)]
    NotInstalled(#[from] NotInstalled),
    #[error(transparent)]
    Git(#[from] GitError),
    #[error(transparent)]
    File(#[from] FileError),
    #[error("making the worktree's folder: {0}")]
    Io(#[from] io::Error),
    #[error(transparent)]
    Session(#[from] SessionError),
    #[error("starting {}: {source}", .provider.name())]
    Start {
        provider: Provider,
        source: SessionError,
    },
    #[error(transparent)]
    Store(#[from] rusqlite::Error),
}

impl From<ThreadError> for RpcError {
    fn from(error: ThreadError) -> Self {
        match error {
            ThreadError::Store(error) => Self::internal(&error),
            other => Self::server(other.to_string()),
        }
    }
}

/// Which copy of its branch a new worktree starts from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Start {
    /// The local branch, as the user has it: quick, and includes their unpushed work.
    Local,
    /// The remote's copy when it's ahead, as when a blocker merged on GitHub.
    Fresh,
}

/// Projects and their threads, and the agents running them. Every change to a thread is logged
/// as an event and sent to every client.
pub(crate) struct Threads {
    store: Store,
    worktrees: PathBuf,
    attachments: Attachments,
    providers: Providers,
    notices: broadcast::Sender<Notice>,
    activity: Arc<watch::Sender<Activity>>,
    terminals: Arc<Terminals>,
    forge: ForgeOptions,
    runs: Mutex<HashMap<ThreadId, Run>>,
    next_run: AtomicU64,
    /// Checks, reviews, ships and merges in progress, which the user can stop.
    line_work: std::sync::Mutex<HashMap<ThreadId, CancellationToken>>,
    /// Threads whose pull request is being watched.
    watching: std::sync::Mutex<HashSet<ThreadId>>,
    /// Held while deciding which tasks start, so two decisions can't start the same one.
    scheduling: Mutex<()>,
    /// Held while a queue changes or sends, so a message can't be sent twice.
    queues: Mutex<()>,
    /// Threads whose work the user stopped to send a queued message next.
    stop_then_send: std::sync::Mutex<HashSet<ThreadId>>,
    tools: AgentTools,
    /// Where the user's own agents are kept.
    personal_agents: PathBuf,
    /// The user's home folder, where git keeps its identity and agent CLIs their sessions.
    user_home: PathBuf,
    /// Clones in progress, by the client's name for each, so they can be cancelled.
    clones: std::sync::Mutex<HashMap<String, CancellationToken>>,
    /// Setups running before a thread's agent starts, which the user can skip.
    setups: std::sync::Mutex<HashMap<ThreadId, CancellationToken>>,
}

/// A live agent session for a thread. It outlives its turns, so a follow-up starts at once.
struct Run {
    /// Tells this run's events from a later run's on the same thread.
    id: u64,
    session: Session,
    /// What the session was started with; a thread switched since needs a new session.
    model: (Option<String>, Option<Effort>),
    turn: Option<ActiveTurn>,
    /// Requests the agent is waiting on, by their id.
    waiting: HashMap<String, Waiting>,
    /// Lets the agent use the task tools while the run lasts.
    _tools: Option<ToolToken>,
}

struct ActiveTurn {
    id: TurnId,
    started: Millis,
    /// What the agent reported the turn cost, when it reports costs.
    cost: Option<u64>,
    /// The model answering: the thread's choice until the agent names the one it used.
    model: Option<String>,
    /// Keeps the daemon from idling out mid-turn.
    _busy: Hold,
}

impl ActiveTurn {
    fn totals(&self) -> TurnTotals {
        TurnTotals {
            duration_ms: u64::try_from(Millis::now().0 - self.started.0).ok(),
            cost_micros: self.cost,
            model: self.model.clone(),
        }
    }
}

/// What a turn took, logged with its end for the turn's footer.
#[derive(Default)]
pub(crate) struct TurnTotals {
    duration_ms: Option<u64>,
    cost_micros: Option<u64>,
    model: Option<String>,
}

impl TurnTotals {
    /// A turn Ferro ran itself, such as a goal's planning, with no agent to report a cost.
    pub(crate) fn since(started: Millis) -> Self {
        Self {
            duration_ms: u64::try_from(Millis::now().0 - started.0).ok(),
            ..Self::default()
        }
    }
}

struct Waiting {
    turn: TurnId,
    item: String,
    request: AgentRequest,
}

impl Threads {
    pub(crate) fn open(
        store: Store,
        home: &Home,
        providers: Providers,
        notices: broadcast::Sender<Notice>,
        activity: Arc<watch::Sender<Activity>>,
        terminals: Arc<Terminals>,
        forge: ForgeOptions,
    ) -> rusqlite::Result<Self> {
        let threads = Self {
            store,
            worktrees: home.worktrees(),
            attachments: Attachments::new(home.attachments()),
            providers,
            notices,
            activity,
            terminals,
            forge,
            runs: Mutex::default(),
            next_run: AtomicU64::default(),
            line_work: std::sync::Mutex::default(),
            watching: std::sync::Mutex::default(),
            scheduling: Mutex::default(),
            queues: Mutex::default(),
            stop_then_send: std::sync::Mutex::default(),
            tools: AgentTools::new(home.root().to_path_buf()),
            personal_agents: home.root().join(crate::agents::PERSONAL_DIR),
            user_home: std::env::home_dir().unwrap_or_else(|| home.root().to_path_buf()),
            clones: std::sync::Mutex::default(),
            setups: std::sync::Mutex::default(),
        };
        threads.end_orphaned_turns()?;
        threads.hold_queues()?;
        if let Err(error) = threads.attachments.prune_staged(STAGED_KEPT) {
            tracing::warn!(%error, "couldn't clear old attachments");
        }
        Ok(threads)
    }

    /// Reads git's identity and agent CLIs' sessions from `home` instead of the user's own.
    /// The user's own home, where setup steps run and git keeps its global config.
    pub(crate) fn user_home(&self) -> &Path {
        &self.user_home
    }

    pub(crate) fn with_user_home(mut self, home: Option<PathBuf>) -> Self {
        if let Some(home) = home {
            self.user_home = home;
        }
        self
    }

    /// Gives agents the task tools, served by `program` with `ferrod mcp`.
    pub(crate) fn with_tools(mut self, program: Option<PathBuf>) -> Self {
        self.tools.serve_with(program);
        self
    }

    /// Ends the turns a previous daemon left running: their agents went with it. A thread that
    /// waits on the user without a turn running, as at a gate, goes on waiting.
    fn end_orphaned_turns(&self) -> rusqlite::Result<()> {
        for thread in self.store.threads()? {
            let open = self.store.open_turn(thread.id)?;
            if open.is_none() && thread.state != ThreadState::Running {
                continue;
            }
            if let Some(turn) = open {
                self.store.append(
                    thread.id,
                    Millis::now(),
                    EventBody::TurnEnded {
                        turn,
                        status: TurnStatus::Interrupted,
                        error: Some(STOPPED.to_owned()),
                        duration_ms: None,
                        cost_micros: None,
                        model: None,
                    },
                )?;
            }
            self.store
                .set_state(thread.id, ThreadState::Idle, None, Millis::now())?;
        }
        Ok(())
    }

    pub(crate) fn subscribe(&self) -> broadcast::Receiver<Notice> {
        self.notices.subscribe()
    }

    pub(crate) async fn providers(&self) -> Vec<ProviderInfo> {
        self.providers.list().await
    }

    pub(crate) fn threads(&self) -> Result<Vec<Thread>, ThreadError> {
        Ok(self.store.threads()?)
    }

    pub(crate) fn events(
        &self,
        thread: ThreadId,
        after: u64,
    ) -> Result<Vec<ThreadEvent>, ThreadError> {
        Ok(self.store.events(thread, after)?)
    }

    /// Makes the thread's worktree on a branch of its own, then starts its first turn.
    pub(crate) async fn create(
        self: &Arc<Self>,
        CreateThread {
            project,
            prompt,
            provider,
            model,
            effort,
            workflow,
            kind,
            work_in,
            from,
            branch_name,
            attachments,
            agent,
        }: CreateThread,
    ) -> Result<Thread, ThreadError> {
        let project = match project {
            Some(id) => self.store.project(id)?.ok_or(ThreadError::NoProject(id))?,
            None => self.scratch_project()?,
        };
        if !project.scratch && !project.path.is_dir() {
            return Err(ThreadError::FolderMissing);
        }
        if let Some(name) = &agent {
            self.named_agent(project.id, name).await?;
        }
        let id = ThreadId::new();
        let (worktree, line) = match (project.default_branch.as_deref(), kind, work_in) {
            (None, ThreadKind::Task, WorkIn::Checkout)
                if project.scratch && workflow.is_none() && from.is_none() =>
            {
                let worktree = scratch::new_folder(&project.path, &title(&prompt)).await?;
                self.notify(Notice::ProjectUpdated(
                    projects::described(project.clone()).await,
                ));
                (worktree, None)
            }
            (None, ThreadKind::Task, WorkIn::Checkout) if workflow.is_none() && from.is_none() => {
                (self.use_folder(&project)?, None)
            }
            (None, ..) => return Err(ThreadError::PlainFolder),
            (Some(default), ThreadKind::Task, WorkIn::Worktree) => (
                self.new_worktree(
                    &project,
                    id,
                    from.as_deref().unwrap_or(default),
                    branch_name.as_deref(),
                    Start::Local,
                )
                .await?,
                workflow.map(Line::new),
            ),
            // The line lands a branch on another, and here there's only the one.
            (Some(_), ThreadKind::Task, WorkIn::Checkout) if workflow.is_some() => {
                return Err(ThreadError::CheckoutLine);
            }
            (Some(_), ThreadKind::Task, WorkIn::Checkout) => {
                (self.use_checkout(&project, from.as_deref()).await?, None)
            }
            // The Planner only reads, so it reads the project's own checkout.
            (Some(default), ThreadKind::Goal, _) => (
                Worktree {
                    base: git::head(&project.path).await?,
                    path: project.path.clone(),
                    branch: default.to_owned(),
                    target: default.to_owned(),
                },
                None,
            ),
        };

        let now = Millis::now();
        let thread = Thread {
            id,
            project: project.id,
            title: title(&prompt),
            kind,
            goal: None,
            provider,
            model,
            effort,
            // Its first turn starts next.
            state: ThreadState::Running,
            worktree,
            line,
            created_at: now,
            updated_at: now,
            archived_at: None,
            pinned_at: None,
            asks: None,
            queue: Queue::default(),
            agent,
        };
        self.store.insert_thread(&thread)?;
        tracing::info!(thread = %id, project = %project.id, "created a thread");
        if kind == ThreadKind::Goal {
            self.add_goal_task(&thread, &prompt)?;
        }
        self.notify(Notice::ThreadUpdated(Box::new(thread)));
        self.name_later(id, prompt.clone());
        let attachments = self.attachments.adopt(id, &attachments).await?;
        self.begin(id, &project, prompt, attachments).await?;
        self.store.thread(id)?.ok_or(ThreadError::NoThread(id))
    }

    /// Starts a new thread's first turn, after the project's setup command when it has one.
    /// Setup can take minutes, so then the turn starts once it's done, and the thread is
    /// returned now.
    pub(super) async fn begin(
        self: &Arc<Self>,
        thread: ThreadId,
        project: &StoredProject,
        prompt: String,
        attachments: Vec<Attachment>,
    ) -> Result<(), ThreadError> {
        let record = self.record(thread)?;
        let setup = project_config::config(&project.path).setup;
        let Some(command) = setup.filter(|_| record.worktree.path != project.path) else {
            return self.send(thread, prompt, attachments).await;
        };
        if self.own_commands(project.id).await? == OwnCommands::Skip {
            self.append(thread, EventBody::SetupUntrusted { command })?;
            return self.send(thread, prompt, attachments).await;
        }
        self.append(
            thread,
            EventBody::SetupStarted {
                command: command.clone(),
            },
        )?;
        let skipped = CancellationToken::new();
        self.setups
            .lock()
            .expect("setups lock")
            .insert(thread, skipped.clone());
        let threads = Arc::clone(self);
        tokio::spawn(async move {
            let check = checks::Check {
                name: SETUP_CHECK.to_owned(),
                command,
            };
            let mut shown: Option<Instant> = None;
            let watched = checks::run_watched(&record.worktree.path, &check, |line| {
                if shown.is_some_and(|at| at.elapsed() < SETUP_OUTPUT_EVERY) {
                    return;
                }
                shown = Some(Instant::now());
                threads.notify(Notice::SetupOutput(SetupOutput {
                    thread,
                    line: line.to_owned(),
                }));
            });
            // Dropping the run when it's skipped kills the setup and whatever it started.
            let ran = tokio::select! {
                result = watched => Some(result),
                () = skipped.cancelled() => None,
            };
            threads.setups.lock().expect("setups lock").remove(&thread);
            let (body, prompt) = match ran {
                Some(result) if result.passed => (EventBody::SetupRan { result }, prompt),
                Some(result) => {
                    let prompt = format!("{prompt}\n\n{}", setup_failed_note(&result));
                    (EventBody::SetupRan { result }, prompt)
                }
                None => (
                    EventBody::SetupSkipped {
                        command: check.command,
                    },
                    format!("{prompt}\n\n{SETUP_SKIPPED_NOTE}"),
                ),
            };
            let started = match threads.append(thread, body) {
                Ok(()) => threads.send(thread, prompt, attachments).await,
                Err(error) => Err(error.into()),
            };
            if let Err(error) = started {
                tracing::error!(%thread, %error, "couldn't start the thread after its setup");
            }
        });
        Ok(())
    }

    /// Stops the thread's setup, if it's still running; its agent then starts without it.
    pub(crate) fn skip_setup(&self, thread: ThreadId) -> Result<(), ThreadError> {
        self.record(thread)?;
        if let Some(setup) = self.setups.lock().expect("setups lock").get(&thread) {
            setup.cancel();
        }
        Ok(())
    }

    /// Starts a turn with the user's message, which also starts the thread's line over.
    pub(crate) async fn send(
        self: &Arc<Self>,
        thread: ThreadId,
        prompt: String,
        attachments: Vec<Attachment>,
    ) -> Result<(), ThreadError> {
        if self.line_working(thread) {
            return Err(ThreadError::Busy);
        }
        let record = self.record(thread)?;
        if record.archived_at.is_some() {
            return Err(ThreadError::Archived);
        }
        if record.kind == ThreadKind::Goal {
            return self.plan(thread, with_attachments(&prompt, &attachments));
        }
        self.user_wrote(thread)?;
        self.send_as(thread, prompt, PromptSource::User, attachments)
            .await
    }

    /// Refuses when a thread not archived already works in the project's checkout.
    fn checkout_free(&self, project: &StoredProject) -> Result<(), ThreadError> {
        match self.store.threads()?.into_iter().find(|thread| {
            thread.project == project.id
                && thread.kind == ThreadKind::Task
                && thread.archived_at.is_none()
                && thread.worktree.path == project.path
        }) {
            Some(other) => Err(ThreadError::CheckoutTaken(other.title)),
            None => Ok(()),
        }
    }

    /// Hands a plain folder to a new thread. Outside git there's no branch to name.
    fn use_folder(&self, project: &StoredProject) -> Result<Worktree, ThreadError> {
        self.checkout_free(project).map_err(|error| match error {
            ThreadError::CheckoutTaken(title) => ThreadError::FolderTaken(title),
            other => other,
        })?;
        Ok(Worktree {
            path: project.path.clone(),
            branch: String::new(),
            base: String::new(),
            target: String::new(),
        })
    }

    /// Hands the project's checkout to a new thread, first switching it to `branch` when given.
    async fn use_checkout(
        &self,
        project: &StoredProject,
        branch: Option<&str>,
    ) -> Result<Worktree, ThreadError> {
        self.checkout_free(project)?;
        let current = git::current_branch(&project.path).await?;
        let branch = match branch.map(git::local_name) {
            Some(wanted) if wanted != current => {
                if git::is_dirty(&project.path).await? {
                    return Err(ThreadError::CheckoutDirty(wanted.to_owned()));
                }
                git::switch(&project.path, wanted).await?;
                wanted.to_owned()
            }
            _ => current,
        };
        Ok(Worktree {
            path: project.path.clone(),
            base: git::head(&project.path).await?,
            target: branch.clone(),
            branch,
        })
    }

    /// Makes a thread's worktree on a branch of its own, `name` or one Ferro names, from the
    /// branch `from`.
    async fn new_worktree(
        &self,
        project: &StoredProject,
        id: ThreadId,
        from: &str,
        name: Option<&str>,
        start: Start,
    ) -> Result<Worktree, ThreadError> {
        let short = &id.to_string()[..SHORT_ID_CHARS];
        let branch = match name {
            Some(name) => {
                git::new_branch_ok(&project.path, name).await?;
                name.to_owned()
            }
            None => format!("{BRANCH_PREFIX}{short}"),
        };
        let folder = self.worktrees.join(&project.name);
        tokio::fs::create_dir_all(&folder).await?;
        let path = folder.join(short);
        let start_at = match start {
            Start::Local => from.to_owned(),
            Start::Fresh => git::freshest(&project.path, from).await,
        };
        // A project added before Ferro filled in a missing name for commits gets one now.
        self.sign_commits(&project.path).await;
        let base = git::add_worktree(&project.path, &path, &branch, &start_at).await?;
        let copy = project_config::config(&project.path).copy;
        project_config::copy_into(&project.path, &path, &copy);
        Ok(Worktree {
            path,
            branch,
            base,
            target: git::local_name(from).to_owned(),
        })
    }

    /// Starts a turn. When the agent can't take it, the turn ends at once as failed and says why.
    async fn send_as(
        self: &Arc<Self>,
        thread: ThreadId,
        prompt: String,
        source: PromptSource,
        attachments: Vec<Attachment>,
    ) -> Result<(), ThreadError> {
        let record = self
            .store
            .thread(thread)?
            .ok_or(ThreadError::NoThread(thread))?;
        let turn = TurnId::new();
        let start = if self.in_git(&record)? {
            snapshot(&record.worktree.path, turn, TURN_START).await
        } else {
            None
        };
        let mut runs = self.runs.lock().await;
        if runs.get(&thread).is_some_and(|run| run.turn.is_some()) {
            return Err(ThreadError::Busy);
        }
        // The model changed since the session started: a new one resumes it with the new model.
        if runs
            .get(&thread)
            .is_some_and(|run| run.model != (record.model.clone(), record.effort))
        {
            runs.remove(&thread);
        }
        // A new session that can't resume the old one, as after a rewind, hears what came first.
        let recap = if runs.contains_key(&thread) || self.store.agent_session(thread)?.is_some() {
            None
        } else {
            self.recap_for(thread)?
        };
        self.session_moves_on(thread)?;
        self.append(
            thread,
            EventBody::TurnStarted {
                turn,
                prompt: prompt.clone(),
                source,
                attachments: attachments.clone(),
            },
        )?;
        if let Some(start) = start {
            self.store.set_turn_start(thread, turn, &start)?;
        }

        let (run, started) = match runs.entry(thread) {
            Entry::Occupied(run) => (run.into_mut(), false),
            Entry::Vacant(slot) => match self.start(&record).await {
                Ok(run) => (slot.insert(run), true),
                Err(error) => return Ok(self.fail(thread, turn, &error)?),
            },
        };
        let prompt = with_attachments(&prompt, &attachments);
        // Told once per session and kept out of the log: it's how Ferro works, not the user's ask.
        let prompt = if started && record.line.is_some() {
            format!("{prompt}\n\n{LINE_NOTE}")
        } else {
            prompt
        };
        let prompt = match recap.filter(|_| started) {
            Some(recap) => format!("{recap}\n\n{prompt}"),
            None => prompt,
        };
        if let Err(error) = run.session.send(&prompt) {
            runs.remove(&thread);
            return Ok(self.fail(thread, turn, &error)?);
        }
        run.turn = Some(ActiveTurn {
            id: turn,
            started: Millis::now(),
            cost: None,
            model: record.model.clone(),
            _busy: Hold::new(&self.activity, Counter::Turns),
        });
        self.set_state(thread, ThreadState::Running)?;
        Ok(())
    }

    /// Stops the agent's turn, or the checks, review, ship or merge running in its place.
    pub(crate) async fn interrupt(&self, thread: ThreadId) -> Result<(), ThreadError> {
        if self.cancel_line_work(thread) {
            return Ok(());
        }
        let mut runs = self.runs.lock().await;
        match runs.get_mut(&thread) {
            Some(run) if run.turn.is_some() => Ok(run.session.interrupt()?),
            _ if self.store.thread(thread)?.is_none() => Err(ThreadError::NoThread(thread)),
            _ => Ok(()),
        }
    }

    pub(crate) async fn answer(
        &self,
        thread: ThreadId,
        request: &str,
        answer: Answer,
    ) -> Result<(), ThreadError> {
        let mut runs = self.runs.lock().await;
        let run = runs.get_mut(&thread).ok_or(ThreadError::NotWaiting)?;
        let Waiting {
            turn,
            item,
            mut request,
        } = run.waiting.remove(request).ok_or(ThreadError::NotWaiting)?;
        run.session.answer(&request, &answer)?;
        request.answer = Some(answer);
        self.append(
            thread,
            EventBody::Item {
                turn,
                item: Item {
                    id: item,
                    status: ItemStatus::Done,
                    kind: ItemKind::Request(request),
                },
            },
        )?;
        // With several open at once, the list says the next one still waiting.
        match run.waiting.values().next() {
            Some(next) => self.set_asking(thread, &next.request)?,
            None => self.set_state(thread, ThreadState::Running)?,
        }
        Ok(())
    }

    /// Stops every agent, ending their turns as interrupted.
    pub(crate) async fn stop_all(&self) {
        let runs = std::mem::take(&mut *self.runs.lock().await);
        for (thread, run) in runs {
            let Some(turn) = run.turn else { continue };
            let ended = self.end_turn(
                thread,
                turn.id,
                TurnStatus::Interrupted,
                Some(STOPPED.to_owned()),
                turn.totals(),
            );
            if let Err(error) = ended {
                tracing::error!(%thread, %error, "couldn't record a stopped turn");
            }
        }
    }

    async fn start(self: &Arc<Self>, thread: &Thread) -> Result<Run, ThreadError> {
        let program = self.providers.program(thread.provider).await??;
        let (events, received) = mpsc::unbounded_channel();
        let (tools, token) = self.tools.issue(thread.id).unzip();
        let params = SessionParams {
            program,
            cwd: thread.worktree.path.clone(),
            mode: mode(self.store.settings()?.access),
            model: thread.model.clone(),
            effort: thread.effort,
            resume: self.store.resume(thread.id)?,
            untrusted: self
                .untrusted(thread.project, &thread.worktree.path)
                .await?,
            readable: vec![self.attachments.root().to_path_buf()],
            tools,
            instructions: self.instructions(thread).await?,
        };
        let session = Session::start(thread.provider, params, events)
            .await
            .map_err(|source| ThreadError::Start {
                provider: thread.provider,
                source,
            })?;
        let id = self.next_run.fetch_add(1, Ordering::Relaxed);
        tokio::spawn(Arc::clone(self).follow(thread.id, id, received));
        Ok(Run {
            id,
            session,
            model: (thread.model.clone(), thread.effort),
            turn: None,
            waiting: HashMap::new(),
            _tools: token,
        })
    }

    /// Records what a run's agent does until it exits.
    async fn follow(
        self: Arc<Self>,
        thread: ThreadId,
        run: u64,
        mut events: mpsc::UnboundedReceiver<AgentEvent>,
    ) {
        while let Some(event) = events.recv().await {
            match self.apply(thread, run, event).await {
                Ok(Some((ended, status))) => {
                    self.snapshot_end(thread, ended).await;
                    if status == TurnStatus::Completed {
                        self.name_after_first_reply(thread);
                    }
                    self.after_turn(thread, status);
                    let ended = if status == TurnStatus::Completed {
                        WorkEnded::Finished
                    } else {
                        WorkEnded::Stopped
                    };
                    self.after_work(thread, ended);
                }
                Ok(None) => {}
                Err(error) => tracing::error!(%thread, %error, "couldn't record the agent's work"),
            }
        }
    }

    async fn snapshot_end(&self, thread: ThreadId, turn: TurnId) {
        let record = match self.store.thread(thread) {
            Ok(Some(record)) => record,
            Ok(None) => return,
            Err(error) => {
                tracing::error!(%thread, %error, "couldn't read the thread");
                return;
            }
        };
        if !self.in_git(&record).unwrap_or(true) {
            return;
        }
        let Some(end) = snapshot(&record.worktree.path, turn, TURN_END).await else {
            return;
        };
        if let Err(error) = self.store.set_turn_end(turn, &end) {
            tracing::error!(%turn, %error, "couldn't record the turn's snapshot");
        }
    }

    pub(crate) async fn files(&self, thread: ThreadId) -> Result<Vec<WorktreeFile>, ThreadError> {
        let record = self.record(thread)?;
        if self.in_git(&record)? {
            Ok(files::list(&record.worktree.path).await?)
        } else {
            Ok(files::list_plain(&record.worktree.path).await?)
        }
    }

    /// Whether the thread's project is in git; a plain folder's threads have no branches,
    /// snapshots or changes to show.
    pub(super) fn in_git(&self, record: &Thread) -> Result<bool, ThreadError> {
        let project = self
            .store
            .project(record.project)?
            .ok_or(ThreadError::NoProject(record.project))?;
        Ok(project.default_branch.is_some())
    }

    pub(crate) async fn read_file(
        &self,
        thread: ThreadId,
        path: &str,
    ) -> Result<FileContent, ThreadError> {
        Ok(files::read(&self.worktree(thread)?, path).await?)
    }

    pub(crate) fn worktree(&self, thread: ThreadId) -> Result<PathBuf, ThreadError> {
        Ok(self.record(thread)?.worktree.path)
    }

    /// Where the thread works, its project's own folder, and whether the commands that folder's
    /// config names may run.
    pub(crate) async fn workplace(&self, thread: ThreadId) -> Result<Workplace, ThreadError> {
        let record = self.record(thread)?;
        let project = self
            .store
            .project(record.project)?
            .ok_or(ThreadError::NoProject(record.project))?;
        Ok(Workplace {
            worktree: record.worktree.path,
            own: self.own_commands(project.id).await?,
            folder: project.path,
        })
    }

    /// Records one thing the agent did; returns the turn it ended and how, if it ended one.
    async fn apply(
        &self,
        thread: ThreadId,
        run_id: u64,
        event: AgentEvent,
    ) -> rusqlite::Result<Option<(TurnId, TurnStatus)>> {
        let mut runs = self.runs.lock().await;
        let Some(run) = runs.get_mut(&thread).filter(|run| run.id == run_id) else {
            return Ok(None);
        };
        let turn = run.turn.as_ref().map(|turn| turn.id);
        match event {
            AgentEvent::Session(session) => self.store.set_agent_session(thread, Some(&session))?,
            AgentEvent::SessionLost => self.store.set_agent_session(thread, None)?,
            AgentEvent::Item(item) => {
                let Some(turn) = turn else { return Ok(None) };
                let asks = match &item.kind {
                    ItemKind::Request(request) if request.answer.is_none() => Some(request.clone()),
                    _ => None,
                };
                if let Some(request) = asks.clone() {
                    let waiting = Waiting {
                        turn,
                        item: item.id.clone(),
                        request,
                    };
                    run.waiting.insert(waiting.request.id.clone(), waiting);
                }
                self.append(thread, EventBody::Item { turn, item })?;
                if let Some(request) = &asks {
                    self.set_asking(thread, request)?;
                }
            }
            AgentEvent::Delta { item, text } => {
                if let Some(turn) = turn {
                    self.notify(Notice::ItemDelta(ItemDelta {
                        thread,
                        turn,
                        item,
                        text,
                    }));
                }
            }
            AgentEvent::Context(usage) => self.append(thread, EventBody::Context { usage })?,
            AgentEvent::Spent(micros) => {
                if let Some(turn) = &mut run.turn {
                    turn.cost = Some(turn.cost.unwrap_or_default() + micros);
                }
                self.record_spend(thread, micros);
            }
            AgentEvent::Model(model) => {
                if let Some(turn) = &mut run.turn {
                    turn.model = Some(model);
                }
            }
            AgentEvent::TurnEnded { status, error } => {
                run.waiting.clear();
                if let Some(turn) = run.turn.take() {
                    self.end_turn(thread, turn.id, status, error, turn.totals())?;
                    return Ok(Some((turn.id, status)));
                }
            }
            AgentEvent::Exited { error } => {
                let run = runs.remove(&thread).expect("found above");
                if let Some(turn) = run.turn {
                    let error = match error {
                        Some(error) => error,
                        None => self.stopped_agent(thread)?,
                    };
                    self.end_turn(
                        thread,
                        turn.id,
                        TurnStatus::Failed,
                        Some(error),
                        turn.totals(),
                    )?;
                    return Ok(Some((turn.id, TurnStatus::Failed)));
                }
            }
        }
        Ok(None)
    }

    /// Says which agent stopped, for a turn it left without a reason.
    fn stopped_agent(&self, thread: ThreadId) -> rusqlite::Result<String> {
        let provider = self
            .store
            .thread(thread)?
            .map_or_else(Provider::default, |thread| thread.provider);
        Ok(format!("{} stopped.", provider.name()))
    }

    fn fail(&self, thread: ThreadId, turn: TurnId, error: &impl ToString) -> rusqlite::Result<()> {
        let totals = TurnTotals::default();
        self.end_turn(
            thread,
            turn,
            TurnStatus::Failed,
            Some(error.to_string()),
            totals,
        )
    }

    fn end_turn(
        &self,
        thread: ThreadId,
        turn: TurnId,
        status: TurnStatus,
        error: Option<String>,
        totals: TurnTotals,
    ) -> rusqlite::Result<()> {
        self.append(
            thread,
            EventBody::TurnEnded {
                turn,
                status,
                error,
                duration_ms: totals.duration_ms,
                cost_micros: totals.cost_micros,
                model: totals.model,
            },
        )?;
        // A finished turn on a line goes straight on to its checks.
        let checks_next = status == TurnStatus::Completed
            && self
                .store
                .thread(thread)?
                .and_then(|record| record.line)
                .is_some_and(|line| line.stage != Stage::Done);
        let state = match status {
            TurnStatus::Failed => ThreadState::Failed,
            _ if checks_next => ThreadState::Running,
            _ => ThreadState::Idle,
        };
        self.set_state(thread, state)
    }

    fn append(&self, thread: ThreadId, body: EventBody) -> rusqlite::Result<()> {
        let event = self.store.append(thread, Millis::now(), body)?;
        self.notify(Notice::ThreadEvent(event));
        Ok(())
    }

    fn set_state(&self, thread: ThreadId, state: ThreadState) -> rusqlite::Result<()> {
        if let Some(updated) = self.store.set_state(thread, state, None, Millis::now())? {
            self.notify(Notice::ThreadUpdated(Box::new(updated)));
        }
        Ok(())
    }

    /// The thread waits on the user to answer `request`.
    fn set_asking(&self, thread: ThreadId, request: &AgentRequest) -> rusqlite::Result<()> {
        let asks = Ask::from(request);
        let updated =
            self.store
                .set_state(thread, ThreadState::NeedsYou, Some(&asks), Millis::now())?;
        if let Some(updated) = updated {
            self.notify(Notice::ThreadUpdated(Box::new(updated)));
        }
        Ok(())
    }

    fn notify(&self, notice: Notice) {
        // Fails only when no client is connected, and they catch up from the log.
        self.notices.send(notice).ok();
    }
}

/// Where a thread's terminals run, and what its project lets them start.
pub(crate) struct Workplace {
    pub(crate) worktree: PathBuf,
    pub(crate) folder: PathBuf,
    pub(crate) own: OwnCommands,
}

const HEAD: &str = "HEAD";

/// Told to the agent when the worktree's setup failed, so it can fix that first.
fn setup_failed_note(result: &CheckResult) -> String {
    format!(
        "The project's setup command (`{}`) failed in this worktree. Fix that first. It printed:\n\n```\n{}\n```",
        result.command, result.output
    )
}

/// Snapshots the worktree at one edge of a turn, for its diff. A failure costs only that diff,
/// so it's logged rather than failing the turn.
fn mode(access: Access) -> Mode {
    match access {
        Access::Ask => Mode::Ask,
        Access::Auto => Mode::Auto,
        Access::FullAccess => Mode::FullAccess,
    }
}

async fn snapshot(worktree: &Path, turn: TurnId, edge: &str) -> Option<String> {
    let name = format!("{SNAPSHOT_REFS}{turn}/{edge}");
    match git::snapshot(worktree, Some(&name)).await {
        Ok(commit) => Some(commit),
        Err(error) => {
            tracing::warn!(%turn, %error, "couldn't snapshot the worktree");
            None
        }
    }
}
