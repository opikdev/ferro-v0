//! The stations of the line a thread's change runs down: the project's checks, the Reviewer, the
//! forge, and commit messages. `threads::line` moves threads from one to the next.

pub(crate) mod checks;
pub(crate) mod commit_message;
pub(crate) mod forge;
pub(crate) mod read_only;
pub(crate) mod review;
