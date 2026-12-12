mod queue;
mod settings;
mod tasks;

use std::error::Error;
use std::ffi::OsString;
use std::os::unix::ffi::{OsStrExt as _, OsStringExt as _};
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::sync::{Mutex, MutexGuard};

use ferro_agents::Resume;
use ferro_protocol::{
    Ask, Effort, EventBody, Line, Millis, ProjectColor, ProjectId, ProjectSetup, TaskId, Thread,
    ThreadEvent, ThreadId, ThreadState, TurnId, Worktree,
};
use rusqlite::types::Type;
use rusqlite::{Connection, OptionalExtension as _, Row, params};
use rusqlite_migration::{M, Migrations};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;

/// Applied in order; append new ones, never edit one that has shipped.
const MIGRATIONS: [&str; 18] = [
    include_str!("store/001-threads.sql"),
    include_str!("store/002-runtimes.sql"),
    include_str!("store/003-snapshots.sql"),
    include_str!("store/004-line.sql"),
    include_str!("store/005-tasks.sql"),
    include_str!("store/006-settings.sql"),
    include_str!("store/007-archive-pin.sql"),
    include_str!("store/008-asks.sql"),
    include_str!("store/009-target.sql"),
    include_str!("store/010-plain-folders.sql"),
    include_str!("store/011-queue.sql"),
    include_str!("store/012-board.sql"),
    include_str!("store/013-task-source.sql"),
    include_str!("store/014-named-agents.sql"),
    include_str!("store/015-project-identity.sql"),
    include_str!("store/016-providers.sql"),
    include_str!("store/017-scratch.sql"),
    include_str!("store/018-forks.sql"),
];
const THREAD_COLUMNS: &str = "id, project, title, state, worktree_path, branch, base, created_at, \
                              updated_at, provider, model, effort, line, kind, goal, archived_at, \
                              pinned_at, asks, target, queue, agent";
const PROJECT_COLUMNS: &str =
    "id, name, path, default_branch, added_at, trusted_setup, color, letters, root_commit, scratch";
/// Projects the user hasn't removed.
const LIVE: &str = "removed_at IS NULL";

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
    /// `None` for a plain folder outside git.
    pub(crate) default_branch: Option<String>,
    pub(crate) added_at: Millis,
    /// The setup the user trusted, if any.
    pub(crate) trusted_setup: Option<ProjectSetup>,
    /// Chosen when it's added; `None` only for a project added before tiles were kept.
    pub(crate) color: Option<ProjectColor>,
    pub(crate) letters: Option<String>,
    /// The repository's first commit, which finds it again after its folder moves.
    pub(crate) root_commit: Option<String>,
    /// "No project", which holds a folder per thread.
    pub(crate) scratch: bool,
}

/// What deleting a thread left behind outside the database, and the tasks it took with it.
#[derive(Debug, Default)]
pub(crate) struct DeletedThread {
    pub(crate) turns: Vec<TurnId>,
    pub(crate) tasks: Vec<TaskId>,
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
        // Off while migrating, as SQLite asks for a table made again; each migration checks the
        // keys before it commits instead.
        db.pragma_update(None, "foreign_keys", false)?;
        let migrations: Migrations<'_> = MIGRATIONS
            .into_iter()
            .map(|sql| M::up(sql).foreign_key_check())
            .collect();
        migrations.to_latest(&mut db)?;
        db.pragma_update(None, "foreign_keys", true)?;
        Ok(Self { db: Mutex::new(db) })
    }

    fn db(&self) -> MutexGuard<'_, Connection> {
        self.db.lock().expect("lock poisoned")
    }

    pub(crate) fn insert_project(&self, project: &StoredProject) -> rusqlite::Result<()> {
        self.db().execute(
            "INSERT INTO projects (id, name, path, default_branch, added_at, color, letters,
                                   root_commit, scratch)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                project.id.to_string(),
                project.name,
                project.path.as_os_str().as_bytes(),
                project.default_branch,
                project.added_at.0,
                project.color.map(ProjectColor::as_str),
                project.letters,
                project.root_commit,
                project.scratch,
            ],
        )?;
        Ok(())
    }

    pub(crate) fn project(&self, id: ProjectId) -> rusqlite::Result<Option<StoredProject>> {
        self.db()
            .query_row(
                &format!("SELECT {PROJECT_COLUMNS} FROM projects WHERE id = ?1 AND {LIVE}"),
                [id.to_string()],
                project,
            )
            .optional()
    }

    /// The project at `path`, removed or not, so adding a removed one's folder brings it back.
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
            "SELECT {PROJECT_COLUMNS} FROM projects WHERE {LIVE} ORDER BY added_at"
        ))?;
        statement.query_map([], project)?.collect()
    }

    pub(crate) fn update_project(&self, project: &StoredProject) -> rusqlite::Result<()> {
        self.db().execute(
            "UPDATE projects SET name = ?2, path = ?3, default_branch = ?4, color = ?5,
                                 letters = ?6, root_commit = ?7
             WHERE id = ?1",
            params![
                project.id.to_string(),
                project.name,
                project.path.as_os_str().as_bytes(),
                project.default_branch,
                project.color.map(ProjectColor::as_str),
                project.letters,
                project.root_commit,
            ],
        )?;
        Ok(())
    }

    /// Hides a project, or brings it back with `None`.
    pub(crate) fn set_project_removed(
        &self,
        id: ProjectId,
        at: Option<Millis>,
    ) -> rusqlite::Result<()> {
        self.db().execute(
            "UPDATE projects SET removed_at = ?2 WHERE id = ?1",
            params![id.to_string(), at.map(|at| at.0)],
        )?;
        Ok(())
    }

    pub(crate) fn insert_thread(&self, thread: &Thread) -> rusqlite::Result<()> {
        self.db().execute(
            "INSERT INTO threads
               (id, project, title, state, worktree_path, branch, base, created_at, updated_at,
                provider, model, effort, line, kind, goal, archived_at, pinned_at, target, agent)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17,
                     ?18, ?19)",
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
                text(thread.provider),
                thread.model,
                thread.effort.map(text),
                thread.line.as_ref().map(to_json),
                text(thread.kind),
                thread.goal.map(|goal| goal.to_string()),
                thread.archived_at.map(|at| at.0),
                thread.pinned_at.map(|at| at.0),
                thread.worktree.target,
                thread.agent,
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

    /// Threads that aren't archived, most recently updated first.
    pub(crate) fn threads(&self) -> rusqlite::Result<Vec<Thread>> {
        let db = self.db();
        let mut statement = db.prepare(&format!(
            "SELECT {THREAD_COLUMNS} FROM threads WHERE archived_at IS NULL
             ORDER BY updated_at DESC"
        ))?;
        statement.query_map([], thread)?.collect()
    }

    /// Most recently archived first.
    pub(crate) fn archived_threads(&self) -> rusqlite::Result<Vec<Thread>> {
        let db = self.db();
        let mut statement = db.prepare(&format!(
            "SELECT {THREAD_COLUMNS} FROM threads WHERE archived_at IS NOT NULL
               AND project IN (SELECT id FROM projects WHERE {LIVE})
             ORDER BY archived_at DESC"
        ))?;
        statement.query_map([], thread)?.collect()
    }

    /// The threads a goal's tasks started.
    pub(crate) fn goal_threads(&self, goal: ThreadId) -> rusqlite::Result<Vec<Thread>> {
        let db = self.db();
        let mut statement = db.prepare(&format!(
            "SELECT {THREAD_COLUMNS} FROM threads WHERE goal = ?1"
        ))?;
        statement.query_map([goal.to_string()], thread)?.collect()
    }

    /// Leaves `updated_at` alone, so a rename doesn't reorder the sidebar.
    pub(crate) fn set_title(&self, id: ThreadId, title: &str) -> rusqlite::Result<Option<Thread>> {
        self.update_returning(id, "title = ?2", title)
    }

    pub(crate) fn set_branch(
        &self,
        id: ThreadId,
        branch: &str,
    ) -> rusqlite::Result<Option<Thread>> {
        self.update_returning(id, "branch = ?2", branch)
    }

    pub(crate) fn set_model(
        &self,
        id: ThreadId,
        model: &str,
        effort: Option<Effort>,
    ) -> rusqlite::Result<Option<Thread>> {
        self.db()
            .query_row(
                &format!(
                    "UPDATE threads SET model = ?2, effort = ?3 WHERE id = ?1 \
                     RETURNING {THREAD_COLUMNS}"
                ),
                params![id.to_string(), model, effort.map(text)],
                thread,
            )
            .optional()
    }

    pub(crate) fn set_archived(
        &self,
        id: ThreadId,
        at: Option<Millis>,
    ) -> rusqlite::Result<Option<Thread>> {
        self.update_returning(id, "archived_at = ?2", at.map(|at| at.0))
    }

    pub(crate) fn set_pinned(
        &self,
        id: ThreadId,
        at: Option<Millis>,
    ) -> rusqlite::Result<Option<Thread>> {
        self.update_returning(id, "pinned_at = ?2", at.map(|at| at.0))
    }

    /// Makes a thread a goal's task started into a thread of its own.
    pub(crate) fn detach_from_goal(&self, id: ThreadId) -> rusqlite::Result<Option<Thread>> {
        self.update_returning(id, "goal = ?2", None::<String>)
    }

    fn update_returning(
        &self,
        id: ThreadId,
        assignment: &str,
        value: impl rusqlite::ToSql,
    ) -> rusqlite::Result<Option<Thread>> {
        self.db()
            .query_row(
                &format!(
                    "UPDATE threads SET {assignment} WHERE id = ?1 RETURNING {THREAD_COLUMNS}"
                ),
                params![id.to_string(), value],
                thread,
            )
            .optional()
    }

    /// Removes a thread with its log, snapshots and the tasks that point at it. Returns the turns
    /// whose snapshot refs the repository still holds, and the removed tasks.
    pub(crate) fn delete_thread(&self, id: ThreadId) -> rusqlite::Result<DeletedThread> {
        let mut db = self.db();
        let transaction = db.transaction()?;
        let id = id.to_string();
        let turns = {
            let mut statement =
                transaction.prepare("SELECT turn FROM snapshots WHERE thread = ?1")?;
            statement
                .query_map([&id], |row| parsed(row, 0))?
                .collect::<rusqlite::Result<Vec<TurnId>>>()?
        };
        let tasks = {
            let mut statement = transaction.prepare(
                "WITH own AS (SELECT id FROM tasks WHERE thread = ?1)
                     DELETE FROM tasks WHERE id IN own OR parent IN own RETURNING id",
            )?;
            statement
                .query_map([&id], |row| parsed(row, 0))?
                .collect::<rusqlite::Result<Vec<TaskId>>>()?
        };
        transaction.execute("DELETE FROM events WHERE thread = ?1", [&id])?;
        transaction.execute("DELETE FROM snapshots WHERE thread = ?1", [&id])?;
        transaction.execute("DELETE FROM threads WHERE id = ?1", [&id])?;
        transaction.commit()?;
        Ok(DeletedThread { turns, tasks })
    }

    /// Sets what the thread is doing and what, if anything, it asks the user. Returns the
    /// updated thread, or `None` if there's no such thread.
    pub(crate) fn set_state(
        &self,
        id: ThreadId,
        state: ThreadState,
        asks: Option<&Ask>,
        at: Millis,
    ) -> rusqlite::Result<Option<Thread>> {
        self.db()
            .query_row(
                &format!(
                    "UPDATE threads SET state = ?2, asks = ?3, updated_at = ?4 WHERE id = ?1
                     RETURNING {THREAD_COLUMNS}"
                ),
                params![id.to_string(), text(state), asks.map(to_json), at.0],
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
                    "UPDATE threads SET line = ?2, state = ?3, asks = NULL, updated_at = ?4 WHERE id = ?1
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
        Ok(self.resume(id)?.map(|resume| match resume {
            Resume::Continue(session) | Resume::Fork(session) => session,
        }))
    }

    /// The agent session the thread's next start carries on, or copies when it's a fork's.
    pub(crate) fn resume(&self, id: ThreadId) -> rusqlite::Result<Option<Resume>> {
        self.db()
            .query_row(
                "SELECT agent_session, fork_session FROM threads WHERE id = ?1",
                [id.to_string()],
                |row| {
                    let session: Option<String> = row.get(0)?;
                    let fork: bool = row.get(1)?;
                    Ok(session.map(|session| {
                        if fork {
                            Resume::Fork(session)
                        } else {
                            Resume::Continue(session)
                        }
                    }))
                },
            )
            .optional()
            .map(Option::flatten)
    }

    /// Forks not yet started that would copy `session` start over instead.
    pub(crate) fn drop_forks_of(&self, session: &str) -> rusqlite::Result<()> {
        self.db().execute(
            "UPDATE threads SET agent_session = NULL, fork_session = 0 \
             WHERE fork_session = 1 AND agent_session = ?1",
            [session],
        )?;
        Ok(())
    }

    /// Has the fork's first start copy `session`.
    pub(crate) fn set_fork_session(&self, id: ThreadId, session: &str) -> rusqlite::Result<()> {
        self.db().execute(
            "UPDATE threads SET agent_session = ?2, fork_session = 1 WHERE id = ?1",
            params![id.to_string(), session],
        )?;
        Ok(())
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

    /// Records snapshots a turn copied from another thread already has.
    pub(crate) fn copy_turn_snapshots(
        &self,
        thread: ThreadId,
        turn: TurnId,
        start: &str,
        end: Option<&str>,
    ) -> rusqlite::Result<()> {
        self.db().execute(
            "INSERT INTO snapshots (turn, thread, start, end) VALUES (?1, ?2, ?3, ?4)",
            params![turn.to_string(), thread.to_string(), start, end],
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
            "UPDATE threads SET agent_session = ?2, fork_session = 0 WHERE id = ?1",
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
        color: row
            .get::<_, Option<String>>(6)?
            .as_deref()
            .and_then(ProjectColor::from_name),
        letters: row.get(7)?,
        root_commit: row.get(8)?,
        scratch: row.get(9)?,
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
            target: row.get(18)?,
        },
        created_at: Millis(row.get(7)?),
        updated_at: Millis(row.get(8)?),
        provider: from_text(row, 9)?,
        model: row.get(10)?,
        effort: optional_text(row, 11)?,
        line: optional_json(row, 12)?,
        kind: from_text(row, 13)?,
        goal: optional_parsed(row, 14)?,
        archived_at: row.get::<_, Option<i64>>(15)?.map(Millis),
        pinned_at: row.get::<_, Option<i64>>(16)?.map(Millis),
        asks: optional_json(row, 17)?,
        queue: json(row, 19)?,
        agent: row.get(20)?,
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

#[cfg(test)]
mod tests {
    use rusqlite::Connection;
    use rusqlite_migration::{M, Migrations};

    use ferro_protocol::TaskStatus;

    use super::{MIGRATIONS, Store};

    /// The migration that makes the projects table again, before it, so it meets real data.
    const BEFORE_PLAIN_FOLDERS: usize = 9;
    /// The migration that turns a goal's tasks into the Board's.
    const BEFORE_BOARD: usize = 11;

    #[test]
    fn projects_and_their_threads_come_through_the_plain_folder_migration() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let path = dir.path().join("ferro.db");
        let mut db = Connection::open(&path).expect("the database opens");
        let before: Migrations<'_> = MIGRATIONS[..BEFORE_PLAIN_FOLDERS]
            .iter()
            .map(|sql| M::up(sql))
            .collect();
        before
            .to_latest(&mut db)
            .expect("the earlier migrations run");
        db.execute_batch(
            "INSERT INTO projects (id, name, path, default_branch, added_at, trusted_setup)
               VALUES ('p1', 'repo', CAST('/repo' AS BLOB), 'main', 1, NULL);
             INSERT INTO threads (id, project, title, state, worktree_path, branch, base,
                                  created_at, updated_at)
               VALUES ('t1', 'p1', 'Fix it', 'idle', CAST('/w' AS BLOB), 'ferro/a', 'abc', 1, 1);",
        )
        .expect("the rows go in");
        drop(db);

        let store = Store::open(&path).expect("the store migrates");
        let db = store.db();
        let kept: (String, Option<String>, String) = db
            .query_row(
                "SELECT projects.name, projects.default_branch, threads.title
                   FROM threads JOIN projects ON projects.id = threads.project",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .expect("the thread keeps its project");
        assert_eq!(
            kept,
            (
                "repo".to_owned(),
                Some("main".to_owned()),
                "Fix it".to_owned()
            )
        );
        let orphan = db.execute(
            "INSERT INTO threads (id, project, title, state, worktree_path, branch, base,
                                  created_at, updated_at)
               VALUES ('t2', 'nope', 'Lost', 'idle', CAST('/w' AS BLOB), '', '', 1, 1)",
            [],
        );
        assert!(orphan.is_err(), "foreign keys are checked again");
    }

    #[test]
    fn a_goals_tasks_become_its_children_on_the_board() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let path = dir.path().join("ferro.db");
        let mut db = Connection::open(&path).expect("the database opens");
        let before: Migrations<'_> = MIGRATIONS[..BEFORE_BOARD]
            .iter()
            .map(|sql| M::up(sql))
            .collect();
        before
            .to_latest(&mut db)
            .expect("the earlier migrations run");
        db.execute_batch(
            "INSERT INTO projects (id, name, path, default_branch, added_at)
               VALUES ('00000000-0000-4000-8000-000000000001', 'repo', CAST('/repo' AS BLOB), 'main', 1);
             INSERT INTO threads (id, project, title, state, worktree_path, branch, base,
                                  created_at, updated_at, kind, model)
               VALUES ('00000000-0000-4000-8000-0000000000a0', '00000000-0000-4000-8000-000000000001', 'Add files', 'idle', CAST('/repo' AS BLOB), '', '', 1, 1,
                       'goal', 'big'),
                      ('00000000-0000-4000-8000-0000000000b0', '00000000-0000-4000-8000-000000000001', 'Add alpha', 'idle', CAST('/w' AS BLOB), 'ferro/a', 'abc', 3,
                       3, 'task', NULL);
             INSERT INTO tasks (id, goal, project, title, prompt, criteria, blocked_by, state,
                                thread, created_at)
               VALUES ('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-0000000000a0', '00000000-0000-4000-8000-000000000001', 'Add alpha', 'Write alpha', '[\"it exists\"]', '[]',
                       'started', '00000000-0000-4000-8000-0000000000b0', 2),
                      ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-0000000000a0', '00000000-0000-4000-8000-000000000001', 'Add beta', 'Write beta', '[]', '[\"00000000-0000-4000-8000-00000000000a\"]', 'approved',
                       NULL, 2),
                      ('00000000-0000-4000-8000-00000000000c', '00000000-0000-4000-8000-0000000000a0', '00000000-0000-4000-8000-000000000001', 'Add gamma', 'Write gamma', '[]', '[]', 'draft', NULL,
                       2);",
        )
        .expect("the rows go in");
        drop(db);

        let store = Store::open(&path).expect("the store migrates");
        let shape: Vec<_> = store
            .tasks()
            .expect("the tasks load")
            .into_iter()
            .map(|task| {
                (
                    task.number,
                    task.title,
                    task.parent.map(|parent| parent.to_string()),
                    task.status,
                    task.model,
                )
            })
            .collect();
        let goal = Some("00000000-0000-4000-8000-0000000000a0".to_owned());
        let big = Some("big".to_owned());
        assert_eq!(
            shape,
            [
                (
                    1,
                    "Add files".to_owned(),
                    None,
                    TaskStatus::Started,
                    big.clone()
                ),
                (
                    2,
                    "Add alpha".to_owned(),
                    goal.clone(),
                    TaskStatus::Started,
                    big.clone()
                ),
                (
                    3,
                    "Add beta".to_owned(),
                    goal.clone(),
                    TaskStatus::Todo,
                    big.clone()
                ),
                (4, "Add gamma".to_owned(), goal, TaskStatus::Triage, big),
            ]
        );
    }
}
