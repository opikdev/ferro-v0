//! The stations work passes through: the Planner that splits a goal into tasks, then for each
//! change the project's checks, the Reviewer, the forge, and commit messages. `threads` moves work
//! from one to the next.

pub(crate) mod checks;
pub(crate) mod commit_message;
pub(crate) mod forge;
pub(crate) mod planner;
pub(crate) mod read_only;
pub(crate) mod review;
