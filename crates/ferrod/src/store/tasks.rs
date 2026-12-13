//! The project's tasks.

use ferro_protocol::{Millis, ProjectId, Task, TaskId};
use rusqlite::{OptionalExtension as _, Row, params};

use super::{Store, from_text, json, optional_parsed, optional_text, parsed, text, to_json};

const TASK_COLUMNS: &str = "id, project, number, title, description, criteria, priority, parent, \
     blocked_by, status, delegate, workflow, provider, model, effort, made_by, rank, thread, \
     created_at, updated_at, source, agent";
/// Every column but the id, as an upsert sets them, so children keep pointing at their parent.
const UPDATE_COLUMNS: &str = "project = excluded.project, number = excluded.number, \
     title = excluded.title, description = excluded.description, criteria = excluded.criteria, \
     priority = excluded.priority, parent = excluded.parent, blocked_by = excluded.blocked_by, \
     status = excluded.status, delegate = excluded.delegate, workflow = excluded.workflow, \
     provider = excluded.provider, model = excluded.model, effort = excluded.effort, \
     made_by = excluded.made_by, rank = excluded.rank, thread = excluded.thread, \
     created_at = excluded.created_at, updated_at = excluded.updated_at, \
     source = excluded.source, agent = excluded.agent";

impl Store {
    /// Saves a task, new or changed, whole.
    pub(crate) fn save_task(&self, task: &Task) -> rusqlite::Result<()> {
        self.db().execute(
            &format!(
                "INSERT INTO tasks ({TASK_COLUMNS})
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16,
                         ?17, ?18, ?19, ?20, ?21, ?22)
                 ON CONFLICT (id) DO UPDATE SET {UPDATE_COLUMNS}"
            ),
            params![
                task.id.to_string(),
                task.project.to_string(),
                task.number,
                task.title,
                task.description,
                to_json(&task.criteria),
                text(task.priority),
                task.parent.map(|parent| parent.to_string()),
                to_json(&task.blocked_by),
                text(task.status),
                text(task.delegate),
                text(task.workflow),
                text(task.provider),
                task.model,
                task.effort.map(text),
                text(task.made_by),
                task.rank,
                task.thread.map(|thread| thread.to_string()),
                task.created_at.0,
                task.updated_at.0,
                task.source.map(|source| source.to_string()),
                task.agent,
            ],
        )?;
        Ok(())
    }

    /// Every task, by project and number.
    pub(crate) fn tasks(&self) -> rusqlite::Result<Vec<Task>> {
        let db = self.db();
        let mut query = db.prepare(&format!(
            "SELECT {TASK_COLUMNS} FROM tasks
              WHERE project IN (SELECT id FROM projects WHERE removed_at IS NULL)
              ORDER BY project, number"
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

    /// The number the project's next task gets; numbers are never reused.
    pub(crate) fn next_task_number(&self, project: ProjectId) -> rusqlite::Result<u32> {
        self.db().query_row(
            "SELECT COALESCE(MAX(number), 0) + 1 FROM tasks WHERE project = ?1",
            [project.to_string()],
            |row| row.get(0),
        )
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
        project: parsed(row, 1)?,
        number: row.get(2)?,
        title: row.get(3)?,
        description: row.get(4)?,
        criteria: json(row, 5)?,
        priority: from_text(row, 6)?,
        parent: optional_parsed(row, 7)?,
        blocked_by: json(row, 8)?,
        status: from_text(row, 9)?,
        delegate: from_text(row, 10)?,
        workflow: from_text(row, 11)?,
        provider: from_text(row, 12)?,
        model: row.get(13)?,
        effort: optional_text(row, 14)?,
        made_by: from_text(row, 15)?,
        rank: row.get(16)?,
        thread: optional_parsed(row, 17)?,
        created_at: Millis(row.get(18)?),
        updated_at: Millis(row.get(19)?),
        source: optional_parsed(row, 20)?,
        agent: row.get(21)?,
    })
}
