//! Drives the agent CLIs Ferro runs and reports what they do as protocol items.

mod claude;
mod discovery;
mod event;
mod mode;
mod process;
mod stderr;

pub use claude::{ClaudeSession, SessionError, SessionParams};
pub use discovery::{find, user_path};
pub use event::AgentEvent;
pub use mode::Mode;
