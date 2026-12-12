//! Drives the agent CLIs Ferro runs and reports what they do as protocol items.

mod acp;
mod catalog;
mod claude;
mod codex;
mod discovery;
mod event;
mod mode;
mod process;
mod session;
mod stderr;

pub use acp::AcpSession;
pub use claude::ClaudeSession;
pub use codex::{CodexAccount, CodexSession, account as codex_account};
pub use discovery::{find, find_all, user_path};
pub use event::AgentEvent;
pub use mode::Mode;
pub use session::{
    Resume, Session, SessionError, SessionParams, ToolServer, Untrusted, commands, models, program,
    steers,
};
