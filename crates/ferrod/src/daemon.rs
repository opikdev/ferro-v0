use std::future::ready;
use std::sync::Arc;

use ferro_protocol::{
    AddProject, Agent, AnswerRequest, CreateThread, FileChange, FileContent, GetChanges, Handler,
    InterruptTurn, ListFiles, Notice, PROTOCOL_VERSION, Project, ReadFile, RpcError, SendTurn,
    Thread, ThreadEvent, ThreadEvents, VersionInfo, WorktreeFile,
};
use tokio::sync::{broadcast, watch};
use tokio_util::sync::CancellationToken;

use crate::lifecycle::{Activity, Counter, Hold};
use crate::threads::Threads;

/// The state every connection shares, and the RPC handler.
pub(crate) struct Daemon {
    pub(crate) shutdown: CancellationToken,
    activity: Arc<watch::Sender<Activity>>,
    pub(crate) threads: Arc<Threads>,
}

impl Daemon {
    pub(crate) fn new(
        shutdown: CancellationToken,
        activity: Arc<watch::Sender<Activity>>,
        threads: Arc<Threads>,
    ) -> Self {
        Self {
            shutdown,
            activity,
            threads,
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

    fn project_list(&self, (): ()) -> impl Future<Output = Result<Vec<Project>, RpcError>> {
        ready(self.threads.projects().map_err(RpcError::from))
    }

    async fn changes_get(&self, params: GetChanges) -> Result<Vec<FileChange>, RpcError> {
        Ok(self.threads.changes(params).await?)
    }

    async fn files_list(&self, params: ListFiles) -> Result<Vec<WorktreeFile>, RpcError> {
        Ok(self.threads.files(params.thread).await?)
    }

    async fn files_read(&self, params: ReadFile) -> Result<FileContent, RpcError> {
        Ok(self.threads.read_file(params.thread, &params.path).await?)
    }

    async fn agent_list(&self, (): ()) -> Result<Vec<Agent>, RpcError> {
        Ok(self.threads.agents().await)
    }

    fn thread_list(&self, (): ()) -> impl Future<Output = Result<Vec<Thread>, RpcError>> {
        ready(self.threads.threads().map_err(RpcError::from))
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
        Ok(self.threads.send(params.thread, params.prompt).await?)
    }

    async fn turn_interrupt(&self, params: InterruptTurn) -> Result<(), RpcError> {
        Ok(self.threads.interrupt(params.thread).await?)
    }

    async fn request_answer(&self, params: AnswerRequest) -> Result<(), RpcError> {
        Ok(self
            .threads
            .answer(params.thread, &params.request, params.answer)
            .await?)
    }
}
