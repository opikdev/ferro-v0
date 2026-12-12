use std::future::ready;
use std::sync::Arc;

use ferro_protocol::{
    AddAttachment, AddProject, Agent, AgentCommand, AgentRef, AnswerRequest, Attachment, BoardFile,
    BoardSearch, BoardTask, BranchCommit, Branches, CheckSetup, CloneProject, CloneRef,
    CreateProject, CreateThread, DeleteThread, DictationAudio, DictationText, EditQueued, EditTask,
    FileChange, FileContent, FileSides, ForkTurn, GetChanges, GetFileSides, GitIdentity, GoalRef,
    Handler, InterruptTurn, Issue, LineAction, ListCommands, ListFiles, ListTerminals,
    LocateProject, MoveTask, NewTask, Notice, OpenTerminal, PROTOCOL_VERSION, PinThread, Project,
    ProjectConfigView, ProjectRef, ProjectSetup, ProjectSuggestion, ProviderInfo, QueuedRef,
    ReadFile, Readiness, RenameThread, ResizeTerminal, RevertChange, RevertUndo, RewindTurn,
    RpcError, RunSetup, SaveAgent, SendTurn, SetCommitter, SetMergeWhenGreen, SetModel,
    SetProjectConfig, SetTaskStatus, SetTrust, Settings, SetupReview, SpeechModel, Spend, SpendDay,
    Task, TaskRef, Terminal, TerminalRef, TerminalScrollback, Thread, ThreadEvent, ThreadEvents,
    ThreadRef, UpdateProject, VersionInfo, WorktreeFile, WriteTerminal,
};
use tokio::sync::{broadcast, watch};
use tokio_util::sync::CancellationToken;

use crate::lifecycle::{Activity, Counter, Hold};
use crate::speech::Speech;
use crate::terminals::Terminals;
use crate::threads::Threads;

/// The state every connection shares, and the RPC handler.
pub(crate) struct Daemon {
    pub(crate) shutdown: CancellationToken,
    activity: Arc<watch::Sender<Activity>>,
    pub(crate) threads: Arc<Threads>,
    terminals: Arc<Terminals>,
    speech: Arc<Speech>,
}

impl Daemon {
    pub(crate) fn new(
        shutdown: CancellationToken,
        activity: Arc<watch::Sender<Activity>>,
        threads: Arc<Threads>,
        terminals: Arc<Terminals>,
        speech: Arc<Speech>,
    ) -> Self {
        Self {
            shutdown,
            activity,
            threads,
            terminals,
            speech,
        }
    }

    /// Counts a client as connected until the returned hold drops.
    pub(crate) fn connect(&self) -> Hold {
        Hold::new(&self.activity, Counter::Clients)
    }

    pub(crate) fn notices(&self) -> broadcast::Receiver<Notice> {
        self.threads.subscribe()
    }
}

impl Handler for Daemon {
    fn daemon_version(&self, (): ()) -> impl Future<Output = Result<VersionInfo, RpcError>> {
        ready(Ok(VersionInfo {
            version: env!("CARGO_PKG_VERSION").to_owned(),
            protocol: PROTOCOL_VERSION,
            pid: std::process::id(),
        }))
    }

    fn daemon_shutdown(&self, (): ()) -> impl Future<Output = Result<(), RpcError>> {
        tracing::info!("shutdown requested");
        self.shutdown.cancel();
        ready(Ok(()))
    }

    async fn project_add(&self, params: AddProject) -> Result<Project, RpcError> {
        Ok(self.threads.add_project(&params.path).await?)
    }

    async fn project_list(&self, (): ()) -> Result<Vec<Project>, RpcError> {
        Ok(self.threads.projects().await?)
    }

    async fn project_setup(&self, params: ProjectRef) -> Result<ProjectSetup, RpcError> {
        Ok(self.threads.project_setup(params.project).await?)
    }

    async fn project_branches(&self, params: ProjectRef) -> Result<Branches, RpcError> {
        Ok(self.threads.project_branches(params.project).await?)
    }

    async fn project_fetch(&self, params: ProjectRef) -> Result<Branches, RpcError> {
        Ok(self.threads.project_fetch(params.project).await?)
    }

    async fn project_suggest(&self, (): ()) -> Result<Vec<ProjectSuggestion>, RpcError> {
        Ok(self.threads.suggest_projects().await?)
    }

    async fn project_commands(&self, params: ListCommands) -> Result<Vec<AgentCommand>, RpcError> {
        Ok(self
            .threads
            .project_commands(params.project, params.provider)
            .await?)
    }

    async fn project_files(&self, params: ProjectRef) -> Result<Vec<WorktreeFile>, RpcError> {
        Ok(self.threads.project_files(params.project).await?)
    }

    async fn project_update(&self, params: UpdateProject) -> Result<Project, RpcError> {
        Ok(self.threads.update_project(params).await?)
    }

    async fn project_remove(&self, params: ProjectRef) -> Result<(), RpcError> {
        Ok(self.threads.remove_project(params.project).await?)
    }

    async fn project_locate(&self, params: LocateProject) -> Result<Project, RpcError> {
        Ok(self
            .threads
            .locate_project(params.project, &params.path)
            .await?)
    }

    async fn project_init(&self, params: ProjectRef) -> Result<Project, RpcError> {
        Ok(self.threads.init_project(params.project).await?)
    }

    async fn project_create(&self, params: CreateProject) -> Result<Project, RpcError> {
        Ok(self
            .threads
            .create_project(&params.name, &params.parent)
            .await?)
    }

    async fn project_clone(&self, params: CloneProject) -> Result<Project, RpcError> {
        Ok(self.threads.clone_project(params).await?)
    }

    fn project_cancel_clone(&self, params: CloneRef) -> impl Future<Output = Result<(), RpcError>> {
        self.threads.cancel_clone(&params.clone);
        ready(Ok(()))
    }

    async fn setup_check(&self, params: CheckSetup) -> Result<Readiness, RpcError> {
        Ok(self.threads.check_setup(params.project).await?)
    }

    async fn setup_run(&self, params: RunSetup) -> Result<Terminal, RpcError> {
        let command = self.threads.setup_command(params.step).await?;
        Ok(self
            .terminals
            .open_setup(self.threads.user_home(), &command, params.size)?)
    }

    async fn project_committer(&self, params: ProjectRef) -> Result<Option<GitIdentity>, RpcError> {
        Ok(self.threads.committer(params.project).await?)
    }

    async fn project_set_committer(&self, params: SetCommitter) -> Result<GitIdentity, RpcError> {
        Ok(self
            .threads
            .set_committer(params.project, &params.name, &params.email)
            .await?)
    }

    async fn project_set_trust(&self, params: SetTrust) -> Result<Project, RpcError> {
        Ok(self
            .threads
            .set_trust(params.project, params.trusted)
            .await?)
    }

    fn settings_get(&self, (): ()) -> impl Future<Output = Result<Settings, RpcError>> {
        ready(self.threads.settings().map_err(RpcError::from))
    }

    fn settings_set(&self, params: Settings) -> impl Future<Output = Result<Settings, RpcError>> {
        ready(self.threads.set_settings(params).map_err(RpcError::from))
    }

    fn spend_today(&self, (): ()) -> impl Future<Output = Result<Spend, RpcError>> {
        ready(self.threads.spend().map_err(RpcError::from))
    }

    fn spend_history(&self, (): ()) -> impl Future<Output = Result<Vec<SpendDay>, RpcError>> {
        ready(self.threads.spend_history().map_err(RpcError::from))
    }

    async fn project_config(&self, params: ProjectRef) -> Result<ProjectConfigView, RpcError> {
        Ok(self.threads.project_config(params.project).await?)
    }

    async fn project_set_config(
        &self,
        params: SetProjectConfig,
    ) -> Result<ProjectConfigView, RpcError> {
        Ok(self
            .threads
            .set_project_config(params.project, params.config)
            .await?)
    }

    async fn project_review(&self, params: ProjectRef) -> Result<SetupReview, RpcError> {
        Ok(self.threads.review_setup(params.project).await?)
    }

    async fn changes_get(&self, params: GetChanges) -> Result<Vec<FileChange>, RpcError> {
        Ok(self.threads.changes(params).await?)
    }

    async fn changes_commits(&self, params: ThreadRef) -> Result<Vec<BranchCommit>, RpcError> {
        Ok(self.threads.commits(params.thread).await?)
    }

    async fn changes_sides(&self, params: GetFileSides) -> Result<FileSides, RpcError> {
        Ok(self.threads.sides(params).await?)
    }

    async fn changes_revert(&self, params: RevertChange) -> Result<RevertUndo, RpcError> {
        Ok(self.threads.revert(params).await?)
    }

    async fn changes_undo(&self, params: RevertUndo) -> Result<(), RpcError> {
        Ok(self.threads.undo_revert(params).await?)
    }

    async fn files_list(&self, params: ListFiles) -> Result<Vec<WorktreeFile>, RpcError> {
        Ok(self.threads.files(params.thread).await?)
    }

    async fn files_read(&self, params: ReadFile) -> Result<FileContent, RpcError> {
        Ok(self.threads.read_file(params.thread, &params.path).await?)
    }

    async fn terminal_open(&self, params: OpenTerminal) -> Result<Terminal, RpcError> {
        let place = self.threads.workplace(params.thread).await?;
        Ok(self
            .terminals
            .open(params.thread, &place, params.purpose, params.size)?)
    }

    fn terminal_list(
        &self,
        params: ListTerminals,
    ) -> impl Future<Output = Result<Vec<Terminal>, RpcError>> {
        ready(Ok(self.terminals.list(params.thread)))
    }

    fn terminal_scrollback(
        &self,
        params: TerminalRef,
    ) -> impl Future<Output = Result<TerminalScrollback, RpcError>> {
        ready(
            self.terminals
                .scrollback(params.terminal)
                .map_err(RpcError::from),
        )
    }

    fn terminal_write(&self, params: WriteTerminal) -> impl Future<Output = Result<(), RpcError>> {
        ready(
            self.terminals
                .write(params.terminal, &params.data)
                .map_err(RpcError::from),
        )
    }

    fn terminal_resize(
        &self,
        params: ResizeTerminal,
    ) -> impl Future<Output = Result<(), RpcError>> {
        ready(
            self.terminals
                .resize(params.terminal, params.size)
                .map_err(RpcError::from),
        )
    }

    fn terminal_restart(
        &self,
        params: TerminalRef,
    ) -> impl Future<Output = Result<Terminal, RpcError>> {
        ready(
            self.terminals
                .restart(params.terminal)
                .map_err(RpcError::from),
        )
    }

    fn terminal_stop(&self, params: TerminalRef) -> impl Future<Output = Result<(), RpcError>> {
        ready(self.terminals.stop(params.terminal).map_err(RpcError::from))
    }

    fn terminal_close(&self, params: TerminalRef) -> impl Future<Output = Result<(), RpcError>> {
        ready(
            self.terminals
                .close(params.terminal)
                .map_err(RpcError::from),
        )
    }

    fn line_ship(&self, params: LineAction) -> impl Future<Output = Result<(), RpcError>> {
        ready(self.threads.ship(params.thread).map_err(RpcError::from))
    }

    fn line_merge(&self, params: LineAction) -> impl Future<Output = Result<(), RpcError>> {
        ready(self.threads.merge(params.thread).map_err(RpcError::from))
    }

    fn line_set_merge_when_green(
        &self,
        params: SetMergeWhenGreen,
    ) -> impl Future<Output = Result<(), RpcError>> {
        ready(
            self.threads
                .set_merge_when_green(params.thread, params.on)
                .map_err(RpcError::from),
        )
    }

    async fn provider_list(&self, (): ()) -> Result<Vec<ProviderInfo>, RpcError> {
        Ok(self.threads.providers().await)
    }

    async fn provider_refresh(&self, (): ()) -> Result<Vec<ProviderInfo>, RpcError> {
        Ok(self.threads.refresh_providers().await)
    }

    fn task_list(&self, (): ()) -> impl Future<Output = Result<Vec<Task>, RpcError>> {
        ready(self.threads.tasks().map_err(RpcError::from))
    }

    fn task_create(&self, params: NewTask) -> impl Future<Output = Result<Task, RpcError>> {
        ready(self.threads.create_task(params).map_err(RpcError::from))
    }

    fn task_edit(&self, params: EditTask) -> impl Future<Output = Result<Task, RpcError>> {
        ready(self.threads.edit_task(params).map_err(RpcError::from))
    }

    async fn task_set_status(&self, params: SetTaskStatus) -> Result<Task, RpcError> {
        Ok(self
            .threads
            .set_task_status(params.task, params.status)
            .await?)
    }

    fn task_move(&self, params: MoveTask) -> impl Future<Output = Result<(), RpcError>> {
        ready(self.threads.move_task(params).map_err(RpcError::from))
    }

    fn task_approve(&self, params: TaskRef) -> impl Future<Output = Result<(), RpcError>> {
        ready(
            self.threads
                .approve_task(params.task)
                .map_err(RpcError::from),
        )
    }

    async fn task_start(&self, params: TaskRef) -> Result<(), RpcError> {
        Ok(self.threads.start_task_now(params.task).await?)
    }

    fn task_discard(&self, params: TaskRef) -> impl Future<Output = Result<(), RpcError>> {
        ready(
            self.threads
                .discard_task(params.task)
                .map_err(RpcError::from),
        )
    }

    fn goal_approve_all(&self, params: GoalRef) -> impl Future<Output = Result<(), RpcError>> {
        ready(
            self.threads
                .approve_goal(params.goal)
                .map_err(RpcError::from),
        )
    }

    async fn goal_interrupt(&self, params: GoalRef) -> Result<(), RpcError> {
        Ok(self.threads.interrupt_goal(params.goal).await?)
    }

    async fn issue_list(&self, params: ProjectRef) -> Result<Vec<Issue>, RpcError> {
        Ok(self.threads.issues(params.project).await?)
    }

    fn board_task(&self, params: BoardTask) -> impl Future<Output = Result<String, RpcError>> {
        ready(self.threads.board_task(&params).map_err(RpcError::from))
    }

    fn board_search(&self, params: BoardSearch) -> impl Future<Output = Result<String, RpcError>> {
        ready(self.threads.board_search(&params).map_err(RpcError::from))
    }

    fn board_file(&self, params: BoardFile) -> impl Future<Output = Result<String, RpcError>> {
        ready(self.threads.board_file(&params).map_err(RpcError::from))
    }

    async fn agent_list(&self, (): ()) -> Result<Vec<Agent>, RpcError> {
        Ok(self.threads.agents().await?)
    }

    async fn agent_save(&self, params: SaveAgent) -> Result<Agent, RpcError> {
        Ok(self.threads.save_named_agent(params).await?)
    }

    async fn agent_delete(&self, params: AgentRef) -> Result<(), RpcError> {
        Ok(self.threads.delete_named_agent(params).await?)
    }

    fn thread_list(&self, (): ()) -> impl Future<Output = Result<Vec<Thread>, RpcError>> {
        ready(self.threads.threads().map_err(RpcError::from))
    }

    fn thread_rename(
        &self,
        params: RenameThread,
    ) -> impl Future<Output = Result<Thread, RpcError>> {
        ready(
            self.threads
                .rename(params.thread, &params.title)
                .map_err(RpcError::from),
        )
    }

    async fn attachment_add(&self, params: AddAttachment) -> Result<Attachment, RpcError> {
        Ok(self
            .threads
            .add_attachment(&params.name, &params.data)
            .await?)
    }

    fn speech_model(&self, (): ()) -> impl Future<Output = Result<SpeechModel, RpcError>> {
        ready(Ok(self.speech.model()))
    }

    fn speech_download(&self, (): ()) -> impl Future<Output = Result<SpeechModel, RpcError>> {
        ready(Ok(self.speech.download()))
    }

    fn speech_remove(&self, (): ()) -> impl Future<Output = Result<SpeechModel, RpcError>> {
        ready(
            self.speech
                .remove()
                .map_err(|error| RpcError::internal(&error)),
        )
    }

    async fn dictation_start(&self, (): ()) -> Result<(), RpcError> {
        Ok(self.speech.start().await?)
    }

    async fn dictation_feed(&self, params: DictationAudio) -> Result<DictationText, RpcError> {
        let text = self.speech.feed(&params.pcm).await?;
        Ok(DictationText { text })
    }

    async fn dictation_finish(&self, (): ()) -> Result<DictationText, RpcError> {
        let text = self.speech.finish().await?;
        Ok(DictationText { text })
    }

    fn dictation_cancel(&self, (): ()) -> impl Future<Output = Result<(), RpcError>> {
        self.speech.cancel();
        ready(Ok(()))
    }

    fn thread_set_model(&self, params: SetModel) -> impl Future<Output = Result<Thread, RpcError>> {
        ready(
            self.threads
                .set_model(params.thread, &params.model, params.effort)
                .map_err(RpcError::from),
        )
    }

    fn thread_pin(&self, params: PinThread) -> impl Future<Output = Result<Thread, RpcError>> {
        ready(
            self.threads
                .pin(params.thread, params.pinned)
                .map_err(RpcError::from),
        )
    }

    fn thread_skip_setup(&self, params: ThreadRef) -> impl Future<Output = Result<(), RpcError>> {
        ready(
            self.threads
                .skip_setup(params.thread)
                .map_err(RpcError::from),
        )
    }

    async fn thread_archive(&self, params: ThreadRef) -> Result<Thread, RpcError> {
        Ok(self.threads.archive(params.thread).await?)
    }

    fn thread_unarchive(
        &self,
        params: ThreadRef,
    ) -> impl Future<Output = Result<Thread, RpcError>> {
        ready(
            self.threads
                .unarchive(params.thread)
                .map_err(RpcError::from),
        )
    }

    fn thread_archived(&self, (): ()) -> impl Future<Output = Result<Vec<Thread>, RpcError>> {
        ready(self.threads.archived().map_err(RpcError::from))
    }

    async fn thread_delete(&self, params: DeleteThread) -> Result<(), RpcError> {
        Ok(self.threads.delete(params.thread, params.tasks).await?)
    }

    async fn thread_create(&self, params: CreateThread) -> Result<Thread, RpcError> {
        Ok(self.threads.create(params).await?)
    }

    fn thread_events(
        &self,
        params: ThreadEvents,
    ) -> impl Future<Output = Result<Vec<ThreadEvent>, RpcError>> {
        ready(
            self.threads
                .events(params.thread, params.after)
                .map_err(RpcError::from),
        )
    }

    async fn turn_send(&self, params: SendTurn) -> Result<(), RpcError> {
        Ok(self
            .threads
            .send_with(
                params.thread,
                params.prompt,
                params.mode,
                &params.attachments,
            )
            .await?)
    }

    async fn queue_edit(&self, params: EditQueued) -> Result<(), RpcError> {
        Ok(self
            .threads
            .edit_queued(params.thread, params.id, params.prompt)
            .await?)
    }

    async fn queue_remove(&self, params: QueuedRef) -> Result<(), RpcError> {
        Ok(self.threads.remove_queued(params.thread, params.id).await?)
    }

    async fn queue_send_now(&self, params: QueuedRef) -> Result<(), RpcError> {
        Ok(self
            .threads
            .send_queued_now(params.thread, params.id)
            .await?)
    }

    async fn queue_resume(&self, params: ThreadRef) -> Result<(), RpcError> {
        Ok(self.threads.resume_queue(params.thread).await?)
    }

    async fn turn_interrupt(&self, params: InterruptTurn) -> Result<(), RpcError> {
        Ok(self.threads.interrupt(params.thread).await?)
    }

    async fn turn_rewind(&self, params: RewindTurn) -> Result<Thread, RpcError> {
        Ok(self.threads.rewind(params.thread, params.turn).await?)
    }

    async fn turn_fork(&self, params: ForkTurn) -> Result<Thread, RpcError> {
        Ok(self.threads.fork(params.thread, params.turn).await?)
    }

    async fn request_answer(&self, params: AnswerRequest) -> Result<(), RpcError> {
        Ok(self
            .threads
            .answer(params.thread, &params.request, params.answer)
            .await?)
    }
}
