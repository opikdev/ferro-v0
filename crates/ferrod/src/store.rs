mod settings;
mod tasks;

use std::error::Error;
use std::ffi::OsString;
use std::os::unix::ffi::{OsStrExt as _, OsStringExt as _};
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::sync::{Mutex, MutexGuard};

use ferro_protocol::{
    EventBody, Line, Millis, ProjectId, ProjectSetup, Thread, ThreadEvent, ThreadId, ThreadState,
    TurnId, Worktree,
};
use rusqlite::types::Type;
use rusqlite::{Connection, OptionalExtension as _, Row, params};
use rusqlite_migration::{M, Migrations};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;

/// Applied in order; append new ones, never edit one that has shipped.
const MIGRATIONS: [&str; 6] = [
    include_str!("store/001-threads.sql"),
    include_str!("store/002-runtimes.sql"),
    include_str!("store/003-snapshots.sql"),
    include_str!("store/004-line.sql"),
    include_str!("store/005-tasks.sql"),
    include_str!("store/006-settings.sql"),
];
const THREAD_COLUMNS: &str = "id, project, title, state, worktree_path, branch, base, created_at, \
                              updated_at, runtime, model, effort, line, kind, goal";
const PROJECT_COLUMNS: &str = "id, name, path, default_branch, added_at, trusted_setup";

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("opening Ferro's database: {0}")]
    Open(#[from] rusqlite::Error),
    #[error("updating Ferro's database: {0}")]
    Migrate(#[from] rusqlite_migration::Error),
}

/// A project as stored. Whether it is trusted depends on its files as well, so a `Project` is
/// made from it by reading them.
#[derive(Debug, Clone)]
pub(crate) struct StoredProject {
    pub(crate) id: ProjectId,
    pub(crate) name: String,
    pub(crate) path: PathBuf,
    pub(crate) default_branch: String,
    pub(crate) added_at: Millis,
    /// The setup the user trusted, if any.
    pub(crate) trusted_setup: Option<ProjectSetup>,
}

/// Projects, threads and each thread's event log, in one SQLite file. Queries are short, so they
/// run on the caller's thread behind a lock.
pub(crate) struct Store {
    db: Mutex<Connection>,
}

impl Store {
    pub(crate) fn open(path: &Path) -> Result<Self, StoreError> {
        let mut db = Connection::open(path)?;
        db.pragma_update_and_check(None, "journal_mode", "WAL", |_| Ok(()))?;
        // Safe with WAL: a crash can lose the last commits but never corrupts the file.
        db.pragma_update(None, "synchronous", "NORMAL")?;
        db.pragma_update(None, "foreign_keys", true)?;
        let migrations: Migrations<'_> = MIGRATIONS.into_iter().map(M::up).collect();
        migrations.to_latest(&mut db)?;
        Ok(Self { db: Mutex::new(db) })
    }

    fn db(&self) -> MutexGuard<'_, Connection> {
        self.db.lock().expect("lock poisoned")
    }

    pub(crate) fn insert_project(&self, project: &StoredProject) -> rusqlite::Result<()> {
        self.db().execute(
            "INSERT INTO projects (id, name, path, default_branch, added_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                project.id.to_string(),
                project.name,
                project.path.as_os_str().as_bytes(),
                project.default_branch,
                project.added_at.0,
            ],
        )?;
        Ok(())
    }

    pub(crate) fn project(&self, id: ProjectId) -> rusqlite::Result<Option<StoredProject>> {
        self.db()
            .query_row(
                &format!("SELECT {PROJECT_COLUMNS} FROM projects WHERE id = ?1"),
                [id.to_string()],
                project,
            )
            .optional()
    }

    pub(crate) fn project_at(&self, path: &Path) -> rusqlite::Result<Option<StoredProject>> {
        self.db()
            .query_row(
                &format!("SELECT {PROJECT_COLUMNS} FROM projects WHERE path = ?1"),
                [path.as_os_str().as_bytes()],
                project,
            )
            .optional()
    }

    pub(crate) fn projects(&self) -> rusqlite::Result<Vec<StoredProject>> {
        let db = self.db();
        let mut statement = db.prepare(&format!(
            "SELECT {PROJECT_COLUMNS} FROM projects ORDER BY added_at"
        ))?;
        statement.query_map([], project)?.collect()
    }

    pub(crate) fn insert_thread(&self, thread: &Thread) -> rusqlite::Result<()> {
        self.db().execute(
            "INSERT INTO threads
               (id, project, title, state, worktree_path, branch, base, created_at, updated_at,
                runtime, model, effort, line, kind, goal)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
            params![
                thread.id.to_string(),
                thread.project.to_string(),
                thread.title,
                text(thread.state),
                thread.worktree.path.as_os_str().as_bytes(),
                thread.worktree.branch,
                thread.worktree.base,
                thread.created_at.0,
                thread.updated_at.0,
                text(thread.runtime),
                thread.model,
                thread.effort.map(text),
                thread.line.as_ref().map(to_json),
                text(thread.kind),
                thread.goal.map(|goal| goal.to_string()),
            ],
        )?;
        Ok(())
    }

    pub(crate) fn thread(&self, id: ThreadId) -> rusqlite::Result<Option<Thread>> {
        self.db()
            .query_row(
                &format!("SELECT {THREAD_COLUMNS} FROM threads WHERE id = ?1"),
                [id.to_string()],
                thread,
            )
            .optional()
    }

    /// Most recently updated first.
    pub(crate) fn threads(&self) -> rusqlite::Result<Vec<Thread>> {
        let db = self.db();
        let mut statement = db.prepare(&format!(
            "SELECT {THREAD_COLUMNS} FROM threads ORDER BY updated_at DESC"
        ))?;
        statement.query_map([], thread)?.collect()
    }

    /// Returns the updated thread, or `None` if there's no such thread.
    pub(crate) fn set_state(
        &self,
        id: ThreadId,
        state: ThreadState,
        at: Millis,
    ) -> rusqlite::Result<Option<Thread>> {
        self.db()
            .query_row(
                &format!(
                    "UPDATE threads SET state = ?2, updated_at = ?3 WHERE id = ?1
                     RETURNING {THREAD_COLUMNS}"
                ),
                params![id.to_string(), text(state), at.0],
                thread,
            )
            .optional()
    }

    /// Returns the updated thread, or `None` if there's no such thread.
    pub(crate) fn set_line(
        &self,
        id: ThreadId,
        line: &Line,
        state: ThreadState,
        at: Millis,
    ) -> rusqlite::Result<Option<Thread>> {
        self.db()
            .query_row(
                &format!(
                    "UPDATE threads SET line = ?2, state = ?3, updated_at = ?4 WHERE id = ?1
                     RETURNING {THREAD_COLUMNS}"
                ),
                params![id.to_string(), to_json(line), text(state), at.0],
                thread,
            )
            .optional()
    }

    /// Moves the commit the thread's change is measured against, as after a rebase.
    pub(crate) fn set_base(&self, id: ThreadId, base: &str) -> rusqlite::Result<Option<Thread>> {
        self.db()
            .query_row(
                &format!("UPDATE threads SET base = ?2 WHERE id = ?1 RETURNING {THREAD_COLUMNS}"),
                params![id.to_string(), base],
                thread,
            )
            .optional()
    }

    pub(crate) fn agent_session(&self, id: ThreadId) -> rusqlite::Result<Option<String>> {
        self.db()
            .query_row(
                "SELECT agent_session FROM threads WHERE id = ?1",
                [id.to_string()],
                |row| row.get(0),
            )
            .optional()
            .map(Option::flatten)
    }

    pub(crate) fn set_turn_start(
        &self,
        thread: ThreadId,
        turn: TurnId,
        commit: &str,
    ) -> rusqlite::Result<()> {
        self.db().execute(
            "INSERT INTO snapshots (turn, thread, start) VALUES (?1, ?2, ?3)",
            params![turn.to_string(), thread.to_string(), commit],
        )?;
        Ok(())
    }

    pub(crate) fn set_turn_end(&self, turn: TurnId, commit: &str) -> rusqlite::Result<()> {
        self.db().execute(
            "UPDATE snapshots SET end = ?2 WHERE turn = ?1",
            params![turn.to_string(), commit],
        )?;
        Ok(())
    }

    /// The snapshot commits a turn started from and, once it ended, ended at.
    pub(crate) fn turn_snapshots(
        &self,
        thread: ThreadId,
        turn: TurnId,
    ) -> rusqlite::Result<Option<(String, Option<String>)>> {
        self.db()
            .query_row(
                "SELECT start, end FROM snapshots WHERE turn = ?1 AND thread = ?2",
                [turn.to_string(), thread.to_string()],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
    }

    pub(crate) fn set_agent_session(
        &self,
        id: ThreadId,
        session: Option<&str>,
    ) -> rusqlite::Result<()> {
        self.db().execute(
            "UPDATE threads SET agent_session = ?2 WHERE id = ?1",
            params![id.to_string(), session],
        )?;
        Ok(())
    }

    /// Adds an event at the end of the thread's log.
    pub(crate) fn append(
        &self,
        thread: ThreadId,
        at: Millis,
        body: EventBody,
    ) -> rusqlite::Result<ThreadEvent> {
        let mut db = self.db();
        let transaction = db.transaction()?;
        let seq: u64 = transaction.query_row(
            "SELECT COALESCE(MAX(seq), 0) + 1 FROM events WHERE thread = ?1",
            [thread.to_string()],
            |row| row.get(0),
        )?;
        transaction.execute(
            "INSERT INTO events (thread, seq, at, body) VALUES (?1, ?2, ?3, ?4)",
            params![
                thread.to_string(),
                seq,
                at.0,
                serde_json::to_string(&body).expect("events always serialize"),
            ],
        )?;
        transaction.commit()?;
        Ok(ThreadEvent {
            thread,
            seq,
            at,
            body,
        })
    }

    /// The thread's events with a `seq` above `after`, in order.
    pub(crate) fn events(
        &self,
        thread: ThreadId,
        after: u64,
    ) -> rusqlite::Result<Vec<ThreadEvent>> {
        let db = self.db();
        let mut statement = db.prepare(
            "SELECT seq, at, body FROM events WHERE thread = ?1 AND seq > ?2 ORDER BY seq",
        )?;
        statement
            .query_map(params![thread.to_string(), after], |row| {
                Ok(ThreadEvent {
                    thread,
                    seq: row.get(0)?,
                    at: Millis(row.get(1)?),
                    body: json(row, 2)?,
                })
            })?
            .collect()
    }

    /// The thread's last turn, if it started and never ended.
    pub(crate) fn open_turn(&self, thread: ThreadId) -> rusqlite::Result<Option<TurnId>> {
        self.db()
            .query_row(
                "SELECT json_extract(started.body, '$.turn') FROM events started
                 WHERE started.thread = ?1
                   AND json_extract(started.body, '$.type') = 'turnStarted'
                   AND NOT EXISTS (
                     SELECT 1 FROM events ended
                     WHERE ended.thread = started.thread
                       AND json_extract(ended.body, '$.type') = 'turnEnded'
                       AND json_extract(ended.body, '$.turn') = json_extract(started.body, '$.turn'))
                 ORDER BY started.seq DESC LIMIT 1",
                [thread.to_string()],
                |row| parsed(row, 0),
            )
            .optional()
    }
}

fn project(row: &Row<'_>) -> rusqlite::Result<StoredProject> {
    Ok(StoredProject {
        id: parsed(row, 0)?,
        name: row.get(1)?,
        path: path(row, 2)?,
        default_branch: row.get(3)?,
        added_at: Millis(row.get(4)?),
        trusted_setup: optional_json(row, 5)?,
    })
}

fn thread(row: &Row<'_>) -> rusqlite::Result<Thread> {
    Ok(Thread {
        id: parsed(row, 0)?,
        project: parsed(row, 1)?,
        title: row.get(2)?,
        state: from_text(row, 3)?,
        worktree: Worktree {
            path: path(row, 4)?,
            branch: row.get(5)?,
            base: row.get(6)?,
        },
        created_at: Millis(row.get(7)?),
        updated_at: Millis(row.get(8)?),
        runtime: from_text(row, 9)?,
        model: row.get(10)?,
        effort: optional_text(row, 11)?,
        line: optional_json(row, 12)?,
        kind: from_text(row, 13)?,
        goal: optional_parsed(row, 14)?,
    })
}

fn path(row: &Row<'_>, column: usize) -> rusqlite::Result<PathBuf> {
    let bytes: Vec<u8> = row.get(column)?;
    Ok(OsString::from_vec(bytes).into())
}

fn parsed<T>(row: &Row<'_>, column: usize) -> rusqlite::Result<T>
where
    T: FromStr,
    T::Err: Error + Send + Sync + 'static,
{
    let text: String = row.get(column)?;
    text.parse().map_err(|error| conversion(column, error))
}

fn optional_parsed<T>(row: &Row<'_>, column: usize) -> rusqlite::Result<Option<T>>
where
    T: FromStr,
    T::Err: Error + Send + Sync + 'static,
{
    let text: Option<String> = row.get(column)?;
    text.map(|text| text.parse().map_err(|error| conversion(column, error)))
        .transpose()
}

fn json<T: DeserializeOwned>(row: &Row<'_>, column: usize) -> rusqlite::Result<T> {
    let text: String = row.get(column)?;
    serde_json::from_str(&text).map_err(|error| conversion(column, error))
}

fn optional_json<T: DeserializeOwned>(row: &Row<'_>, column: usize) -> rusqlite::Result<Option<T>> {
    let text: Option<String> = row.get(column)?;
    text.map(|text| serde_json::from_str(&text).map_err(|error| conversion(column, error)))
        .transpose()
}

fn to_json(value: &impl Serialize) -> String {
    serde_json::to_string(value).expect("protocol types always serialize")
}

/// A unit enum as the plain name it serializes to, such as `needsYou`.
fn text(value: impl Serialize) -> String {
    match serde_json::to_value(value).expect("unit enums always serialize") {
        Value::String(name) => name,
        other => unreachable!("not a unit enum: {other}"),
    }
}

fn optional_text<T: DeserializeOwned>(row: &Row<'_>, column: usize) -> rusqlite::Result<Option<T>> {
    let name: Option<String> = row.get(column)?;
    name.map(|name| {
        serde_json::from_value(Value::String(name)).map_err(|error| conversion(column, error))
    })
    .transpose()
}

fn from_text<T: DeserializeOwned>(row: &Row<'_>, column: usize) -> rusqlite::Result<T> {
    let name: String = row.get(column)?;
    serde_json::from_value(Value::String(name)).map_err(|error| conversion(column, error))
}

fn conversion(column: usize, error: impl Error + Send + Sync + 'static) -> rusqlite::Error {
    rusqlite::Error::FromSqlConversionFailure(column, Type::Text, Box::new(error))
}
