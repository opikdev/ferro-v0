//! The messages a thread holds until it's free.

use ferro_protocol::{Queue, Thread, ThreadId};
use rusqlite::{OptionalExtension as _, params};

use super::{Store, THREAD_COLUMNS, thread, to_json};

impl Store {
    /// Replaces the thread's queue, returning the thread as it is now.
    pub(crate) fn set_queue(
        &self,
        id: ThreadId,
        queue: &Queue,
    ) -> rusqlite::Result<Option<Thread>> {
        self.db()
            .query_row(
                &format!("UPDATE threads SET queue = ?2 WHERE id = ?1 RETURNING {THREAD_COLUMNS}"),
                params![id.to_string(), to_json(queue)],
                thread,
            )
            .optional()
    }
}
