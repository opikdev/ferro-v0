//! Settings, and what agents spend against the daily and per-thread budgets.

use ferro_protocol::{
    BudgetWarned, Millis, Notice, ProjectSpend, Settings, Spend, SpendDay, ThreadId,
};

use super::{ThreadError, Threads};

/// The most tasks agents work on at once in one project; each takes a worktree and an agent.
const MAX_TASKS_AT_ONCE: u8 = 5;
/// How far back the spend history goes, today included.
const HISTORY_DAYS: u32 = 7;

impl Threads {
    pub(crate) fn settings(&self) -> Result<Settings, ThreadError> {
        Ok(self.store.settings()?)
    }

    pub(crate) fn set_settings(&self, settings: Settings) -> Result<Settings, ThreadError> {
        if !(1..=MAX_TASKS_AT_ONCE).contains(&settings.tasks_at_once) {
            return Err(ThreadError::BadSettings("Tasks at once go from 1 to 5."));
        }
        if !(1..=100).contains(&settings.warn_at) {
            return Err(ThreadError::BadSettings("Warn at goes from 1% to 100%."));
        }
        self.store.set_settings(&settings)?;
        tracing::info!(?settings, "changed the settings");
        self.notify(Notice::SettingsUpdated(settings));
        Ok(settings)
    }

    pub(crate) fn spend(&self) -> Result<Spend, ThreadError> {
        Ok(Spend {
            today: self.store.spent_today()?,
        })
    }

    /// What agents spent on each of the last week's days, today last; days with nothing spent
    /// are there too, empty, so the chart has no gaps.
    pub(crate) fn spend_history(&self) -> Result<Vec<SpendDay>, ThreadError> {
        let rows = self.store.spend_by_day(HISTORY_DAYS)?;
        Ok(self
            .store
            .recent_days(HISTORY_DAYS)?
            .into_iter()
            .map(|date| SpendDay {
                projects: rows
                    .iter()
                    .filter(|(day, ..)| *day == date)
                    .map(|(_, project, micros)| ProjectSpend {
                        project: *project,
                        micros: *micros,
                    })
                    .collect(),
                date,
            })
            .collect())
    }

    pub(super) fn record_spend(&self, thread: ThreadId, micros: u64) {
        match self.add_spend(thread, micros) {
            Ok(today) => self.notify(Notice::SpendUpdated(Spend { today })),
            Err(error) => tracing::error!(%thread, %error, "couldn't record what a turn cost"),
        }
    }

    /// Records the spend and warns once for each cap it carries past the share the user set.
    /// Returns what was spent today.
    fn add_spend(&self, thread: ThreadId, micros: u64) -> rusqlite::Result<u64> {
        let settings = self.store.settings()?;
        let (today, on_thread) = (self.store.spent_today()?, self.store.spent_on(thread)?);
        self.store.add_spend(thread, Millis::now(), micros)?;
        let crossed = |cap: Option<u64>, before: u64| {
            cap.and_then(|cap| crossing(cap, settings.warn_at, before, before + micros))
        };
        if let Some(percent) = crossed(settings.daily_budget, today) {
            self.notify(Notice::BudgetWarned(BudgetWarned {
                thread: None,
                percent,
            }));
        }
        if let Some(percent) = crossed(settings.thread_budget, on_thread) {
            self.notify(Notice::BudgetWarned(BudgetWarned {
                thread: Some(thread),
                percent,
            }));
        }
        Ok(today + micros)
    }

    /// Whether Ferro may start more work by itself today. What the user sends still runs.
    pub(super) fn within_budget(&self) -> Result<bool, ThreadError> {
        let Some(budget) = self.store.settings()?.daily_budget else {
            return Ok(true);
        };
        Ok(self.store.spent_today()? < budget)
    }

    /// Whether the thread spent its budget, which stops Ferro starting more in it by itself.
    pub(super) fn over_thread_budget(&self, thread: ThreadId) -> Result<bool, ThreadError> {
        let Some(budget) = self.store.settings()?.thread_budget else {
            return Ok(false);
        };
        Ok(self.store.spent_on(thread)? >= budget)
    }
}

/// The percent of `cap` spent, when going from `before` to `after` carried it to `warn_at`
/// percent or past it, but not yet to the cap, which stops work and says so itself.
fn crossing(cap: u64, warn_at: u8, before: u64, after: u64) -> Option<u8> {
    let line = cap.saturating_mul(u64::from(warn_at)) / 100;
    if before >= line || after < line || after >= cap {
        return None;
    }
    u8::try_from(after.saturating_mul(100) / cap).ok()
}

#[cfg(test)]
mod tests {
    use super::crossing;

    #[test]
    fn warns_once_when_spend_crosses_the_line_below_the_cap() {
        assert_eq!(crossing(1000, 80, 700, 850), Some(85));
        assert_eq!(crossing(1000, 80, 800, 900), None, "already past the line");
        assert_eq!(crossing(1000, 80, 100, 700), None, "not there yet");
        assert_eq!(
            crossing(1000, 80, 700, 1000),
            None,
            "the cap says it instead"
        );
        assert_eq!(
            crossing(1000, 100, 900, 999),
            None,
            "warning at the cap is no warning"
        );
    }
}
