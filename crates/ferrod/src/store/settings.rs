//! Settings, what agents spent, and the project setups the user trusted.

use ferro_protocol::{Millis, ProjectId, ProjectSetup, Settings, ThreadId};
use rusqlite::{OptionalExtension as _, params};

use super::{Store, conversion, to_json};

impl Store {
    pub(crate) fn settings(&self) -> rusqlite::Result<Settings> {
        let body: Option<String> = self
            .db()
            .query_row("SELECT body FROM settings WHERE id = 1", [], |row| {
                row.get(0)
            })
            .optional()?;
        body.map_or_else(
            || Ok(Settings::default()),
            |body| serde_json::from_str(&body).map_err(|error| conversion(0, error)),
        )
    }

    pub(crate) fn set_settings(&self, settings: &Settings) -> rusqlite::Result<()> {
        self.db().execute(
            "INSERT INTO settings (id, body) VALUES (1, ?1)
             ON CONFLICT (id) DO UPDATE SET body = excluded.body",
            [to_json(settings)],
        )?;
        Ok(())
    }

    pub(crate) fn add_spend(
        &self,
        thread: ThreadId,
        at: Millis,
        micros: u64,
    ) -> rusqlite::Result<()> {
        self.db().execute(
            "INSERT INTO spend (thread, at, micros) VALUES (?1, ?2, ?3)",
            params![thread.to_string(), at.0, micros],
        )?;
        Ok(())
    }

    /// Spent since midnight on the machine's clock.
    pub(crate) fn spent_today(&self) -> rusqlite::Result<u64> {
        self.db().query_row(
            "SELECT COALESCE(SUM(micros), 0) FROM spend
             WHERE at >= unixepoch('now', 'localtime', 'start of day', 'utc') * 1000",
            [],
            |row| row.get(0),
        )
    }

    pub(crate) fn set_trusted_setup(
        &self,
        project: ProjectId,
        setup: Option<&ProjectSetup>,
    ) -> rusqlite::Result<()> {
        self.db().execute(
            "UPDATE projects SET trusted_setup = ?2 WHERE id = ?1",
            params![project.to_string(), setup.map(to_json)],
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_today_counts() {
        let dir = tempfile::tempdir().expect("a temporary folder");
        let store = Store::open(&dir.path().join("ferro.db")).expect("the store opens");
        let thread = store_thread(&store);
        let day = 24 * 60 * 60 * 1000;
        store
            .add_spend(thread, Millis::now(), 1500)
            .expect("recorded");
        store
            .add_spend(thread, Millis::now(), 2500)
            .expect("recorded");
        store
            .add_spend(thread, Millis(Millis::now().0 - 2 * day), 9000)
            .expect("recorded");

        assert_eq!(store.spent_today().expect("summed"), 4000);
    }

    fn store_thread(store: &Store) -> ThreadId {
        let project = ProjectId::new();
        let thread = ThreadId::new();
        let db = store.db();
        db.execute(
            "INSERT INTO projects (id, name, path, default_branch, added_at)
             VALUES (?1, 'p', x'2f70', 'main', 0)",
            [project.to_string()],
        )
        .expect("project");
        db.execute(
            "INSERT INTO threads (id, project, title, state, worktree_path, branch, base,
                                  created_at, updated_at, runtime)
             VALUES (?1, ?2, 't', 'idle', x'2f77', 'b', 'base', 0, 0, 'claude')",
            params![thread.to_string(), project.to_string()],
        )
        .expect("thread");
        thread
    }
}
