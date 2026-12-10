//! A goal's tasks.

use ferro_protocol::{Millis, Task, TaskId, TaskState, ThreadId};
use rusqlite::{OptionalExtension as _, Row, params};

use super::{Store, from_text, json, optional_parsed, parsed, text, to_json};

const TASK_COLUMNS: &str =
    "id, goal, project, title, prompt, criteria, blocked_by, state, thread, created_at";

impl Store {
    pub(crate) fn insert_task(&self, task: &Task) -> rusqlite::Result<()> {
        self.db().execute(
            &format!(
                "INSERT INTO tasks ({TASK_COLUMNS})
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)"
            ),
            params![
                task.id.to_string(),
                task.goal.to_string(),
                task.project.to_string(),
                task.title,
                task.prompt,
                to_json(&task.criteria),
                to_json(&task.blocked_by),
                text(task.state),
                task.thread.map(|thread| thread.to_string()),
                task.created_at.0,
            ],
        )?;
        Ok(())
    }

    /// Every task, oldest first, which is the order the Planner proposed them in.
    pub(crate) fn tasks(&self) -> rusqlite::Result<Vec<Task>> {
        let db = self.db();
        let mut query = db.prepare(&format!(
            "SELECT {TASK_COLUMNS} FROM tasks ORDER BY created_at, rowid"
        ))?;
        query.query_map([], task)?.collect()
    }

    pub(crate) fn task(&self, id: TaskId) -> rusqlite::Result<Option<Task>> {
        self.db()
            .query_row(
                &format!("SELECT {TASK_COLUMNS} FROM tasks WHERE id = ?1"),
                [id.to_string()],
                task,
            )
            .optional()
    }

    /// Returns the updated task, or `None` if there's no such task.
    pub(crate) fn set_task_state(
        &self,
        id: TaskId,
        state: TaskState,
        thread: Option<ThreadId>,
    ) -> rusqlite::Result<Option<Task>> {
        self.db()
            .query_row(
                &format!(
                    "UPDATE tasks SET state = ?2, thread = ?3 WHERE id = ?1
                     RETURNING {TASK_COLUMNS}"
                ),
                params![
                    id.to_string(),
                    text(state),
                    thread.map(|thread| thread.to_string())
                ],
                task,
            )
            .optional()
    }

    pub(crate) fn delete_task(&self, id: TaskId) -> rusqlite::Result<()> {
        self.db()
            .execute("DELETE FROM tasks WHERE id = ?1", [id.to_string()])?;
        Ok(())
    }
}

fn task(row: &Row<'_>) -> rusqlite::Result<Task> {
    Ok(Task {
        id: parsed(row, 0)?,
        goal: parsed(row, 1)?,
        project: parsed(row, 2)?,
        title: row.get(3)?,
        prompt: row.get(4)?,
        criteria: json(row, 5)?,
        blocked_by: json(row, 6)?,
        state: from_text(row, 7)?,
        thread: optional_parsed(row, 8)?,
        created_at: Millis(row.get(9)?),
    })
}
