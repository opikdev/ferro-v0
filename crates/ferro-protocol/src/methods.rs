use serde_json::Value;

use crate::daemon::VersionInfo;
use crate::typescript::Binding;
use crate::{
    AddAttachment, AddProject, Agent, AgentCommand, AgentRef, AnswerRequest, Attachment, BoardFile,
    BoardSearch, BoardTask, BranchCommit, Branches, CheckSetup, CloneProject, CloneRef,
    CreateProject, CreateThread, DeleteThread, DictationAudio, DictationText, EditQueued, EditTask,
    FileChange, FileContent, FileSides, ForkTurn, GetChanges, GetFileSides, GitIdentity, GoalRef,
    InterruptTurn, Issue, LineAction, ListCommands, ListFiles, ListTerminals, LocateProject,
    MoveTask, NewTask, OpenTerminal, PinThread, Project, ProjectConfigView, ProjectRef,
    ProjectSetup, ProjectSuggestion, ProviderInfo, QueuedRef, ReadFile, Readiness, RenameThread,
    ResizeTerminal, RevertChange, RevertUndo, RewindTurn, RpcError, RunSetup, SaveAgent, SendTurn,
    SetCommitter, SetMergeWhenGreen, SetModel, SetProjectConfig, SetTaskStatus, SetTrust, Settings,
    SetupReview, SpeechModel, Spend, SpendDay, Task, TaskRef, Terminal, TerminalRef,
    TerminalScrollback, Thread, ThreadEvent, ThreadEvents, ThreadRef, UpdateProject, WorktreeFile,
    WriteTerminal,
};

/// Declares every RPC method once: the `Handler` trait ferrod implements, the `dispatch`
/// function that routes a request to it, and the method table the TypeScript client is typed by.
macro_rules! methods {
    ($( $(#[$doc:meta])* $handler:ident: $name:literal ($params:ty) -> $result:ty; )+) => {
        pub trait Handler: Sync {
            $(
                $(#[$doc])*
                fn $handler(
                    &self,
                    params: $params,
                ) -> impl Future<Output = Result<$result, RpcError>> + Send;
            )+
        }

        pub async fn dispatch<H: Handler>(
            handler: &H,
            method: &str,
            params: Value,
        ) -> Result<Value, RpcError> {
            match method {
                $(
                    $name => {
                        let params: $params = serde_json::from_value(params)
                            .map_err(|error| RpcError::invalid_params(&error))?;
                        let result = handler.$handler(params).await?;
                        serde_json::to_value(result).map_err(|error| RpcError::internal(&error))
                    }
                )+
                _ => Err(RpcError::method_not_found(method)),
            }
        }

        pub(crate) fn bindings() -> Vec<Binding> {
            vec![$( Binding::method::<$params, $result>($name), )+]
        }
    };
}

methods! {
    /// The daemon's build and protocol version; the app restarts a daemon that differs from it.
    daemon_version: "daemon.version" (()) -> VersionInfo;
    /// Stops the daemon after this reply is sent.
    daemon_shutdown: "daemon.shutdown" (()) -> ();
    /// Adds the git repository at a path, or returns it if it was already added.
    project_add: "project.add" (AddProject) -> Project;
    project_list: "project.list" (()) -> Vec<Project>;
    /// What the project configures that runs code, as its default branch has it.
    project_setup: "project.setup" (ProjectRef) -> ProjectSetup;
    /// The branches a new thread can start from, local ones first, newest first within each.
    project_branches: "project.branches" (ProjectRef) -> Branches;
    project_fetch: "project.fetch" (ProjectRef) -> Branches;
    /// Folders Claude Code and Codex sessions ran in lately that aren't projects yet, most used
    /// first. Read from their session files; nothing is changed.
    project_suggest: "project.suggest" (()) -> Vec<ProjectSuggestion>;
    project_set_trust: "project.setTrust" (SetTrust) -> Project;
    /// The files in the project's own folder, ignored ones left out, for a new thread to name.
    project_files: "project.files" (ProjectRef) -> Vec<WorktreeFile>;
    /// The commands and skills an agent offers in the project, for `/` to list.
    project_commands: "project.commands" (ListCommands) -> Vec<AgentCommand>;
    project_update: "project.update" (UpdateProject) -> Project;
    /// Takes a project out of Ferro: its threads are archived, its folder stays. Adding the
    /// folder again brings it back with them.
    project_remove: "project.remove" (ProjectRef) -> ();
    /// Points a missing project at its folder's new place, if it's the same repository.
    project_locate: "project.locate" (LocateProject) -> Project;
    /// Starts git in a plain-folder project, committing what's in it.
    project_init: "project.init" (ProjectRef) -> Project;
    /// Makes a new folder with an empty repository and adds it.
    project_create: "project.create" (CreateProject) -> Project;
    /// Clones a repository and adds it, reporting progress as `project.cloneProgress`.
    project_clone: "project.clone" (CloneProject) -> Project;
    /// Stops a clone and deletes the folder it was making.
    project_cancel_clone: "project.cancelClone" (CloneRef) -> ();
    /// What's in the way of running threads: agents, git and GitHub, checked now.
    setup_check: "setup.check" (CheckSetup) -> Readiness;
    /// Runs a setup step, such as an agent's sign-in, in a terminal of its own; a step started
    /// again replaces its earlier run.
    setup_run: "setup.run" (RunSetup) -> Terminal;
    /// Who the project's commits are made as; `None` when git has no name or email for it.
    project_committer: "project.committer" (ProjectRef) -> Option<GitIdentity>;
    /// Sets who the project's commits are made as, in its own git config only.
    project_set_committer: "project.setCommitter" (SetCommitter) -> GitIdentity;
    /// What the project's `.ferro/project.toml` says, read from its own folder.
    project_config: "project.config" (ProjectRef) -> ProjectConfigView;
    /// Writes the project's `.ferro/project.toml`, keeping its comments and anything else in it.
    project_set_config: "project.setConfig" (SetProjectConfig) -> ProjectConfigView;
    /// What the project runs now beside what the user last trusted.
    project_review: "project.review" (ProjectRef) -> SetupReview;

    settings_get: "settings.get" (()) -> Settings;
    settings_set: "settings.set" (Settings) -> Settings;
    spend_today: "spend.today" (()) -> Spend;
    /// What agents spent on each of the last seven days, today last.
    spend_history: "spend.history" (()) -> Vec<SpendDay>;
    /// The agent CLIs on this machine and their models; slow the first time, then cached.
    provider_list: "provider.list" (()) -> Vec<ProviderInfo>;
    /// Lists the agents again, after one was installed or signed in.
    provider_refresh: "provider.refresh" (()) -> Vec<ProviderInfo>;
    /// Every thread that isn't archived, most recently updated first.
    thread_list: "thread.list" (()) -> Vec<Thread>;
    /// Makes a worktree for a new thread and starts its first turn there.
    thread_create: "thread.create" (CreateThread) -> Thread;
    thread_events: "thread.events" (ThreadEvents) -> Vec<ThreadEvent>;
    thread_rename: "thread.rename" (RenameThread) -> Thread;
    /// Keeps a file for a message not sent yet, which then names it by id.
    attachment_add: "attachment.add" (AddAttachment) -> Attachment;
    /// Whether the speech model dictation needs is here.
    speech_model: "speech.model" (()) -> SpeechModel;
    /// Starts downloading the speech model; `speech.updated` follows its progress.
    speech_download: "speech.download" (()) -> SpeechModel;
    speech_remove: "speech.remove" (()) -> SpeechModel;
    /// Starts listening, ending a dictation still running. Slow the first time: the model loads.
    dictation_start: "dictation.start" (()) -> ();
    /// Hears more audio; returns everything heard so far, its last words still open to change.
    dictation_feed: "dictation.feed" (DictationAudio) -> DictationText;
    /// Ends the dictation and returns its text, read again from the whole clip.
    dictation_finish: "dictation.finish" (()) -> DictationText;
    dictation_cancel: "dictation.cancel" (()) -> ();
    thread_set_model: "thread.setModel" (SetModel) -> Thread;
    thread_pin: "thread.pin" (PinThread) -> Thread;
    /// Puts a thread away, keeping its worktree; refused while it runs or waits on the user.
    thread_archive: "thread.archive" (ThreadRef) -> Thread;
    thread_unarchive: "thread.unarchive" (ThreadRef) -> Thread;
    /// Stops a running setup; the agent starts without it.
    thread_skip_setup: "thread.skipSetup" (ThreadRef) -> ();
    /// Archived threads, most recently archived first.
    thread_archived: "thread.archived" (()) -> Vec<Thread>;
    /// Stops the thread and removes it with its worktree and branch. A goal's checkout is the
    /// project's own, so it stays.
    thread_delete: "thread.delete" (DeleteThread) -> ();
    /// Starts a turn, or queues or steers the message as its mode says.
    turn_send: "turn.send" (SendTurn) -> ();
    queue_edit: "queue.edit" (EditQueued) -> ();
    queue_remove: "queue.remove" (QueuedRef) -> ();
    /// Gives a queued message to the running turn when the agent can take it, else stops the
    /// turn and sends the message next.
    queue_send_now: "queue.sendNow" (QueuedRef) -> ();
    /// Sends the queue again after a stop or a failure held it.
    queue_resume: "queue.resume" (ThreadRef) -> ();
    turn_interrupt: "turn.interrupt" (InterruptTurn) -> ();
    /// Takes back a turn and every later one: the worktree as it was before it, and the agent
    /// starting a new session that hears what came before. Refused while the thread works and
    /// once its change has shipped.
    turn_rewind: "turn.rewind" (RewindTurn) -> Thread;
    /// Starts a new thread from a finished turn: its conversation up to that turn, and its files as
    /// the turn left them, on a branch of its own. The thread forked from stays as it is.
    turn_fork: "turn.fork" (ForkTurn) -> Thread;
    request_answer: "request.answer" (AnswerRequest) -> ();
    /// A thread's diff, file by file.
    changes_get: "changes.get" (GetChanges) -> Vec<FileChange>;
    /// The commits on a thread's branch since it started, newest first.
    changes_commits: "changes.commits" (ThreadRef) -> Vec<BranchCommit>;
    /// A changed file's whole text on each side, so a diff can show the lines it left out.
    changes_sides: "changes.sides" (GetFileSides) -> FileSides;
    /// Puts uncommitted lines back as the last commit has them. Refused while the agent works,
    /// as it may be editing the same file. Returns how to undo it.
    changes_revert: "changes.revert" (RevertChange) -> RevertUndo;
    /// Puts back what a revert took away.
    changes_undo: "changes.undo" (RevertUndo) -> ();
    /// Every file in a thread's worktree, ignored ones left out.
    files_list: "files.list" (ListFiles) -> Vec<WorktreeFile>;
    files_read: "files.read" (ReadFile) -> FileContent;
    /// Starts a thread's shell or dev server in its worktree, or returns the one running already.
    terminal_open: "terminal.open" (OpenTerminal) -> Terminal;
    /// A thread's terminals, oldest first.
    terminal_list: "terminal.list" (ListTerminals) -> Vec<Terminal>;
    terminal_scrollback: "terminal.scrollback" (TerminalRef) -> TerminalScrollback;
    terminal_write: "terminal.write" (WriteTerminal) -> ();
    terminal_resize: "terminal.resize" (ResizeTerminal) -> ();
    /// Stops what the terminal runs and starts it again, keeping its id and clearing its output.
    terminal_restart: "terminal.restart" (TerminalRef) -> Terminal;
    /// Stops what the terminal runs but keeps it, so its output can still be read.
    terminal_stop: "terminal.stop" (TerminalRef) -> ();
    /// Stops what the terminal runs and forgets it.
    terminal_close: "terminal.close" (TerminalRef) -> ();
    /// Commits the thread's change and opens its pull request, or readies a local merge.
    line_ship: "line.ship" (LineAction) -> ();
    /// Merges the thread's change into its base branch and removes its worktree.
    line_merge: "line.merge" (LineAction) -> ();
    line_set_merge_when_green: "line.setMergeWhenGreen" (SetMergeWhenGreen) -> ();
    /// Every task, in every project.
    task_list: "task.list" (()) -> Vec<Task>;
    task_create: "task.create" (NewTask) -> Task;
    /// Changes a task that hasn't started.
    task_edit: "task.edit" (EditTask) -> Task;
    task_set_status: "task.setStatus" (SetTaskStatus) -> Task;
    task_move: "task.move" (MoveTask) -> ();
    /// Accepts a task in triage: it goes to Todo and starts once ready.
    task_approve: "task.approve" (TaskRef) -> ();
    /// Starts an unblocked task now, past the limit on how many run at once.
    task_start: "task.start" (TaskRef) -> ();
    task_discard: "task.discard" (TaskRef) -> ();
    /// Accepts every task of a goal that is in triage.
    goal_approve_all: "goal.approveAll" (GoalRef) -> ();
    /// Stops every running task of a goal.
    goal_interrupt: "goal.interrupt" (GoalRef) -> ();
    /// The project's open issues on GitHub, newest first.
    issue_list: "issue.list" (ProjectRef) -> Vec<Issue>;
    /// For an agent: one task, as text it reads.
    board_task: "board.task" (BoardTask) -> String;
    /// For an agent: the project's tasks that match, one line each.
    board_search: "board.search" (BoardSearch) -> String;
    /// For an agent: files a follow-up into Triage, or names open tasks that look the same.
    board_file: "board.file" (BoardFile) -> String;
    /// Every agent: the user's own, then each project's.
    agent_list: "agent.list" (()) -> Vec<Agent>;
    /// Writes an agent's file, renaming it when `previous` names another.
    agent_save: "agent.save" (SaveAgent) -> Agent;
    agent_delete: "agent.delete" (AgentRef) -> ();
}

#[cfg(test)]
mod tests {
    use std::future::ready;

    use serde_json::json;

    use super::*;
    use crate::PROTOCOL_VERSION;

    struct Fixed;

    impl Handler for Fixed {
        fn daemon_version(&self, (): ()) -> impl Future<Output = Result<VersionInfo, RpcError>> {
            ready(Ok(VersionInfo {
                version: "9.9.9".into(),
                protocol: PROTOCOL_VERSION,
                pid: 42,
            }))
        }

        fn daemon_shutdown(&self, (): ()) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(RpcError::new(1, "refused")))
        }

        fn project_add(&self, _: AddProject) -> impl Future<Output = Result<Project, RpcError>> {
            ready(Err(unused()))
        }

        fn project_list(&self, (): ()) -> impl Future<Output = Result<Vec<Project>, RpcError>> {
            ready(Err(unused()))
        }

        fn provider_list(
            &self,
            (): (),
        ) -> impl Future<Output = Result<Vec<ProviderInfo>, RpcError>> {
            ready(Err(unused()))
        }

        fn provider_refresh(
            &self,
            (): (),
        ) -> impl Future<Output = Result<Vec<ProviderInfo>, RpcError>> {
            ready(Err(unused()))
        }

        fn project_update(
            &self,
            _: UpdateProject,
        ) -> impl Future<Output = Result<Project, RpcError>> {
            ready(Err(unused()))
        }

        fn project_remove(&self, _: ProjectRef) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn project_locate(
            &self,
            _: LocateProject,
        ) -> impl Future<Output = Result<Project, RpcError>> {
            ready(Err(unused()))
        }

        fn project_init(&self, _: ProjectRef) -> impl Future<Output = Result<Project, RpcError>> {
            ready(Err(unused()))
        }

        fn project_create(
            &self,
            _: CreateProject,
        ) -> impl Future<Output = Result<Project, RpcError>> {
            ready(Err(unused()))
        }

        fn project_clone(
            &self,
            _: CloneProject,
        ) -> impl Future<Output = Result<Project, RpcError>> {
            ready(Err(unused()))
        }

        fn project_cancel_clone(&self, _: CloneRef) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn setup_check(&self, _: CheckSetup) -> impl Future<Output = Result<Readiness, RpcError>> {
            ready(Err(unused()))
        }
        fn setup_run(&self, _: RunSetup) -> impl Future<Output = Result<Terminal, RpcError>> {
            ready(Err(unused()))
        }

        fn project_committer(
            &self,
            _: ProjectRef,
        ) -> impl Future<Output = Result<Option<GitIdentity>, RpcError>> {
            ready(Err(unused()))
        }

        fn project_set_committer(
            &self,
            _: SetCommitter,
        ) -> impl Future<Output = Result<GitIdentity, RpcError>> {
            ready(Err(unused()))
        }

        fn thread_list(&self, (): ()) -> impl Future<Output = Result<Vec<Thread>, RpcError>> {
            ready(Err(unused()))
        }

        fn thread_create(&self, _: CreateThread) -> impl Future<Output = Result<Thread, RpcError>> {
            ready(Err(unused()))
        }

        fn thread_events(
            &self,
            _: ThreadEvents,
        ) -> impl Future<Output = Result<Vec<ThreadEvent>, RpcError>> {
            ready(Err(unused()))
        }

        fn thread_set_model(&self, _: SetModel) -> impl Future<Output = Result<Thread, RpcError>> {
            ready(Err(unused()))
        }

        fn attachment_add(
            &self,
            _: AddAttachment,
        ) -> impl Future<Output = Result<Attachment, RpcError>> {
            ready(Err(unused()))
        }

        fn speech_model(&self, (): ()) -> impl Future<Output = Result<SpeechModel, RpcError>> {
            ready(Err(unused()))
        }

        fn speech_download(&self, (): ()) -> impl Future<Output = Result<SpeechModel, RpcError>> {
            ready(Err(unused()))
        }

        fn speech_remove(&self, (): ()) -> impl Future<Output = Result<SpeechModel, RpcError>> {
            ready(Err(unused()))
        }

        fn dictation_start(&self, (): ()) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn dictation_feed(
            &self,
            _: DictationAudio,
        ) -> impl Future<Output = Result<DictationText, RpcError>> {
            ready(Err(unused()))
        }

        fn dictation_finish(
            &self,
            (): (),
        ) -> impl Future<Output = Result<DictationText, RpcError>> {
            ready(Err(unused()))
        }

        fn dictation_cancel(&self, (): ()) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn thread_rename(&self, _: RenameThread) -> impl Future<Output = Result<Thread, RpcError>> {
            ready(Err(unused()))
        }

        fn thread_pin(&self, _: PinThread) -> impl Future<Output = Result<Thread, RpcError>> {
            ready(Err(unused()))
        }

        fn thread_archive(&self, _: ThreadRef) -> impl Future<Output = Result<Thread, RpcError>> {
            ready(Err(unused()))
        }

        fn thread_unarchive(&self, _: ThreadRef) -> impl Future<Output = Result<Thread, RpcError>> {
            ready(Err(unused()))
        }

        fn thread_skip_setup(&self, _: ThreadRef) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn thread_archived(&self, (): ()) -> impl Future<Output = Result<Vec<Thread>, RpcError>> {
            ready(Err(unused()))
        }

        fn thread_delete(&self, _: DeleteThread) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn goal_interrupt(&self, _: GoalRef) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn turn_send(&self, _: SendTurn) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn turn_interrupt(&self, _: InterruptTurn) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn project_commands(
            &self,
            _: ListCommands,
        ) -> impl Future<Output = Result<Vec<AgentCommand>, RpcError>> {
            ready(Err(unused()))
        }

        fn project_files(
            &self,
            _: ProjectRef,
        ) -> impl Future<Output = Result<Vec<WorktreeFile>, RpcError>> {
            ready(Err(unused()))
        }

        fn queue_edit(&self, _: EditQueued) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn queue_remove(&self, _: QueuedRef) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn queue_send_now(&self, _: QueuedRef) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn queue_resume(&self, _: ThreadRef) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn turn_rewind(&self, _: RewindTurn) -> impl Future<Output = Result<Thread, RpcError>> {
            ready(Err(unused()))
        }

        fn turn_fork(&self, _: ForkTurn) -> impl Future<Output = Result<Thread, RpcError>> {
            ready(Err(unused()))
        }

        fn request_answer(&self, _: AnswerRequest) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn changes_get(
            &self,
            _: GetChanges,
        ) -> impl Future<Output = Result<Vec<FileChange>, RpcError>> {
            ready(Err(unused()))
        }

        fn changes_commits(
            &self,
            _: ThreadRef,
        ) -> impl Future<Output = Result<Vec<BranchCommit>, RpcError>> {
            ready(Err(unused()))
        }

        fn changes_sides(
            &self,
            _: GetFileSides,
        ) -> impl Future<Output = Result<FileSides, RpcError>> {
            ready(Err(unused()))
        }

        fn changes_revert(
            &self,
            _: RevertChange,
        ) -> impl Future<Output = Result<RevertUndo, RpcError>> {
            ready(Err(unused()))
        }

        fn changes_undo(&self, _: RevertUndo) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn files_list(
            &self,
            _: ListFiles,
        ) -> impl Future<Output = Result<Vec<WorktreeFile>, RpcError>> {
            ready(Err(unused()))
        }

        fn files_read(&self, _: ReadFile) -> impl Future<Output = Result<FileContent, RpcError>> {
            ready(Err(unused()))
        }

        fn terminal_open(
            &self,
            _: OpenTerminal,
        ) -> impl Future<Output = Result<Terminal, RpcError>> {
            ready(Err(unused()))
        }

        fn terminal_list(
            &self,
            _: ListTerminals,
        ) -> impl Future<Output = Result<Vec<Terminal>, RpcError>> {
            ready(Err(unused()))
        }

        fn terminal_scrollback(
            &self,
            _: TerminalRef,
        ) -> impl Future<Output = Result<TerminalScrollback, RpcError>> {
            ready(Err(unused()))
        }

        fn terminal_write(&self, _: WriteTerminal) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn terminal_resize(&self, _: ResizeTerminal) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn terminal_restart(
            &self,
            _: TerminalRef,
        ) -> impl Future<Output = Result<Terminal, RpcError>> {
            ready(Err(unused()))
        }

        fn terminal_stop(&self, _: TerminalRef) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn terminal_close(&self, _: TerminalRef) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn line_ship(&self, _: LineAction) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn line_merge(&self, _: LineAction) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn line_set_merge_when_green(
            &self,
            _: SetMergeWhenGreen,
        ) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn task_list(&self, (): ()) -> impl Future<Output = Result<Vec<Task>, RpcError>> {
            ready(Err(unused()))
        }

        fn task_create(&self, _: NewTask) -> impl Future<Output = Result<Task, RpcError>> {
            ready(Err(unused()))
        }

        fn task_edit(&self, _: EditTask) -> impl Future<Output = Result<Task, RpcError>> {
            ready(Err(unused()))
        }

        fn task_set_status(
            &self,
            _: SetTaskStatus,
        ) -> impl Future<Output = Result<Task, RpcError>> {
            ready(Err(unused()))
        }

        fn task_move(&self, _: MoveTask) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn task_approve(&self, _: TaskRef) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn task_start(&self, _: TaskRef) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn task_discard(&self, _: TaskRef) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn goal_approve_all(&self, _: GoalRef) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn issue_list(&self, _: ProjectRef) -> impl Future<Output = Result<Vec<Issue>, RpcError>> {
            ready(Err(unused()))
        }

        fn board_task(&self, _: BoardTask) -> impl Future<Output = Result<String, RpcError>> {
            ready(Err(unused()))
        }

        fn board_search(&self, _: BoardSearch) -> impl Future<Output = Result<String, RpcError>> {
            ready(Err(unused()))
        }

        fn board_file(&self, _: BoardFile) -> impl Future<Output = Result<String, RpcError>> {
            ready(Err(unused()))
        }

        fn agent_list(&self, (): ()) -> impl Future<Output = Result<Vec<Agent>, RpcError>> {
            ready(Err(unused()))
        }

        fn agent_save(&self, _: SaveAgent) -> impl Future<Output = Result<Agent, RpcError>> {
            ready(Err(unused()))
        }

        fn agent_delete(&self, _: AgentRef) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(unused()))
        }

        fn project_setup(
            &self,
            _: ProjectRef,
        ) -> impl Future<Output = Result<ProjectSetup, RpcError>> {
            ready(Err(unused()))
        }

        fn project_branches(
            &self,
            _: ProjectRef,
        ) -> impl Future<Output = Result<Branches, RpcError>> {
            ready(Err(unused()))
        }

        fn project_fetch(&self, _: ProjectRef) -> impl Future<Output = Result<Branches, RpcError>> {
            ready(Err(unused()))
        }

        fn project_suggest(
            &self,
            (): (),
        ) -> impl Future<Output = Result<Vec<ProjectSuggestion>, RpcError>> {
            ready(Err(unused()))
        }

        fn project_set_trust(
            &self,
            _: SetTrust,
        ) -> impl Future<Output = Result<Project, RpcError>> {
            ready(Err(unused()))
        }

        fn settings_get(&self, (): ()) -> impl Future<Output = Result<Settings, RpcError>> {
            ready(Err(unused()))
        }

        fn settings_set(&self, _: Settings) -> impl Future<Output = Result<Settings, RpcError>> {
            ready(Err(unused()))
        }

        fn spend_today(&self, (): ()) -> impl Future<Output = Result<Spend, RpcError>> {
            ready(Err(unused()))
        }

        fn spend_history(&self, (): ()) -> impl Future<Output = Result<Vec<SpendDay>, RpcError>> {
            ready(Err(unused()))
        }

        fn project_config(
            &self,
            _: ProjectRef,
        ) -> impl Future<Output = Result<ProjectConfigView, RpcError>> {
            ready(Err(unused()))
        }

        fn project_set_config(
            &self,
            _: SetProjectConfig,
        ) -> impl Future<Output = Result<ProjectConfigView, RpcError>> {
            ready(Err(unused()))
        }

        fn project_review(
            &self,
            _: ProjectRef,
        ) -> impl Future<Output = Result<SetupReview, RpcError>> {
            ready(Err(unused()))
        }
    }

    fn unused() -> RpcError {
        RpcError::new(0, "not used by these tests")
    }

    #[tokio::test]
    async fn dispatch_routes_by_name_and_serializes_the_result() {
        let result = dispatch(&Fixed, "daemon.version", Value::Null).await;
        assert_eq!(
            result,
            Ok(json!({"version": "9.9.9", "protocol": PROTOCOL_VERSION, "pid": 42}))
        );
    }

    #[tokio::test]
    async fn handler_errors_pass_through() {
        let result = dispatch(&Fixed, "daemon.shutdown", Value::Null).await;
        assert_eq!(result, Err(RpcError::new(1, "refused")));
    }

    #[tokio::test]
    async fn unknown_methods_are_reported() {
        let error = dispatch(&Fixed, "daemon.explode", Value::Null)
            .await
            .expect_err("unknown method");
        assert_eq!(error.code, RpcError::METHOD_NOT_FOUND);
    }

    #[tokio::test]
    async fn wrong_params_are_reported() {
        let error = dispatch(&Fixed, "daemon.version", json!({"verbose": true}))
            .await
            .expect_err("unit params only");
        assert_eq!(error.code, RpcError::INVALID_PARAMS);
    }
}
