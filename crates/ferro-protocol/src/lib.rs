//! The JSON-RPC 2.0 contract between `ferrod` and its clients, with TypeScript bindings for the app.

mod agent;
mod agent_tools;
mod attachment;
mod changes;
mod daemon;
mod events;
mod files;
mod ids;
mod line;
mod methods;
mod notifications;
mod params;
mod project;
mod project_config;
mod provider;
mod queue;
mod readiness;
mod rpc;
mod settings;
mod speech;
mod task;
mod terminal;
mod thread;
mod time;
mod transcript;
mod typescript;

pub use agent::{Agent, AgentRef, AgentScope, SaveAgent};
pub use agent_tools::{FileTask, GetTask, SearchTasks};
pub use attachment::{AddAttachment, Attachment};
pub use changes::{
    BranchCommit, ChangeScope, FileChange, FileSides, FileStatus, GetChanges, GetFileSides,
    RevertChange, RevertUndo,
};
pub use daemon::{PROTOCOL_VERSION, VersionInfo};
pub use events::{EventBody, ItemDelta, SetupOutput, ThreadEvent};
pub use files::{FileContent, ListFiles, ReadFile, WorktreeFile};
pub use ids::{AttachmentId, ProjectId, PromptId, TaskId, TerminalId, ThreadId, TurnId};
pub use line::{
    CheckResult, CiCheck, CiState, Gate, Line, LineAction, PromptSource, PullRequest,
    SetMergeWhenGreen, Stage, Verdict, Workflow,
};
pub use methods::{Handler, dispatch};
pub use notifications::Notice;
pub use params::{
    AddProject, AnswerRequest, CreateThread, DeleteThread, ForkTurn, GoalTasks, InterruptTurn,
    PinThread, RenameThread, RewindTurn, SendTurn, SetModel, ThreadEvents, ThreadRef,
};
pub use project::{
    AgentFile, Branch, Branches, CloneProgress, CloneProject, CloneRef, CommandKind, CreateProject,
    Hook, LocateProject, McpServer, Project, ProjectColor, ProjectCommand, ProjectSetup,
    ProjectSuggestion, SetTrust, Trust, UpdateProject,
};
pub use project_config::{
    CheckCommand, DEFAULT_FIX_ROUNDS, MAX_FIX_ROUNDS, ProjectConfig, ProjectConfigView,
    SetProjectConfig, SetupReview,
};
pub use provider::{
    AgentCommand, Capabilities, Effort, ListCommands, Provider, ProviderInfo, ProviderModel,
    UnknownName,
};
pub use queue::{EditQueued, Queue, QueuedPrompt, QueuedRef, SendMode};
pub use readiness::{
    CheckSetup, CliStep, Fit, GitHubReadiness, GitIdentity, GitReadiness, ProviderReadiness,
    Readiness, RunSetup, SetCommitter, SetupStep, SignIn,
};
pub use rpc::{JsonRpcVersion, Notification, Outcome, Request, RequestId, Response, RpcError};
pub use settings::{
    Access, BudgetWarned, DEFAULT_TASKS_AT_ONCE, DEFAULT_WARN_AT, ProjectSpend, Settings, Spend,
    SpendDay,
};
pub use speech::{DictationAudio, DictationText, SpeechModel};
pub use task::{
    Delegate, EditTask, GoalRef, Issue, MadeBy, MoveTask, NewTask, Priority, ProjectRef,
    SetTaskStatus, Task, TaskFields, TaskRef, TaskStatus, ThreadKind, WorkIn,
};
pub use terminal::{
    ListTerminals, OpenTerminal, ResizeTerminal, Terminal, TerminalOutput, TerminalPurpose,
    TerminalRef, TerminalScrollback, TerminalSize, TerminalState, WriteTerminal,
};
pub use thread::{Ask, Thread, ThreadState, Worktree};
pub use time::Millis;
pub use transcript::{
    AgentRequest, Answer, ContextUsage, Item, ItemKind, ItemStatus, OUTPUT_LIMIT, PlanStep,
    Question, QuestionOption, RequestKind, StepStatus, Tool, ToolKind, TurnStatus, output_tail,
};
pub use typescript::{BindingsError, export_typescript};
