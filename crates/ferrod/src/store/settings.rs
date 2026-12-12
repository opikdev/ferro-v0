//! Settings, what agents spent, and the project setups the user trusted.

use ferro_protocol::{Millis, ProjectId, ProjectSetup, Settings, ThreadId};
use rusqlite::{OptionalExtension as _, params};

use super::{Store, conversion, parsed, to_json};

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

    /// Everything the thread's turns cost.
    pub(crate) fn spent_on(&self, thread: ThreadId) -> rusqlite::Result<u64> {
        self.db().query_row(
            "SELECT COALESCE(SUM(micros), 0) FROM spend WHERE thread = ?1",
            [thread.to_string()],
            |row| row.get(0),
        )
    }

    /// What each project spent on each of the last `days` days on the machine's clock, as
    /// `(YYYY-MM-DD, project, micros)`, oldest first.
    pub(crate) fn spend_by_day(
        &self,
        days: u32,
    ) -> rusqlite::Result<Vec<(String, ProjectId, u64)>> {
        let db = self.db();
        let mut statement = db.prepare(
            "SELECT date(spend.at / 1000, 'unixepoch', 'localtime') AS day, threads.project,
                    SUM(spend.micros)
             FROM spend JOIN threads ON threads.id = spend.thread
             WHERE spend.at >= unixepoch('now', 'localtime', 'start of day', ?1, 'utc') * 1000
             GROUP BY day, threads.project
             ORDER BY day, threads.project",
        )?;
        let since = format!("-{} days", days.saturating_sub(1));
        statement
            .query_map([since], |row| {
                Ok((row.get(0)?, parsed(row, 1)?, row.get(2)?))
            })?
            .collect()
    }

    /// The last `days` dates on the machine's clock as `YYYY-MM-DD`, today last.
    pub(crate) fn recent_days(&self, days: u32) -> rusqlite::Result<Vec<String>> {
        let db = self.db();
        let mut statement = db.prepare(
            "WITH RECURSIVE back (n) AS (SELECT ?1 - 1 UNION ALL SELECT n - 1 FROM back WHERE n > 0)
             SELECT date('now', 'localtime', '-' || n || ' days') FROM back",
        )?;
        statement.query_map([days], |row| row.get(0))?.collect()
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
        assert_eq!(store.spent_on(thread).expect("summed"), 13000);
    }

    #[test]
    fn spend_by_day_leaves_out_what_came_before() {
        let dir = tempfile::tempdir().expect("a temporary folder");
        let store = Store::open(&dir.path().join("ferro.db")).expect("the store opens");
        let thread = store_thread(&store);
        let day = 24 * 60 * 60 * 1000;
        store
            .add_spend(thread, Millis::now(), 1000)
            .expect("recorded");
        store
            .add_spend(thread, Millis::now(), 500)
            .expect("recorded");
        store
            .add_spend(thread, Millis(Millis::now().0 - 30 * day), 9000)
            .expect("recorded");

        let days = store.spend_by_day(7).expect("grouped");
        assert_eq!(days.len(), 1);
        assert_eq!(days[0].2, 1500);
        let dates = store.recent_days(7).expect("dated");
        assert_eq!(dates.len(), 7);
        assert_eq!(dates.last(), Some(&days[0].0));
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
                                  created_at, updated_at, provider)
             VALUES (?1, ?2, 't', 'idle', x'2f77', 'b', 'base', 0, 0, 'claude')",
            params![thread.to_string(), project.to_string()],
        )
        .expect("thread");
        thread
    }
}
