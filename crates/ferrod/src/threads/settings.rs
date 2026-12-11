//! Settings, and what agents spend against the daily and per-thread budgets.

use ferro_protocol::{Millis, Notice, ProjectSpend, Settings, Spend, SpendDay, ThreadId};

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
        let recorded = self
            .store
            .add_spend(thread, Millis::now(), micros)
            .and_then(|()| self.store.spent_today());
        match recorded {
            Ok(today) => self.notify(Notice::SpendUpdated(Spend { today })),
            Err(error) => tracing::error!(%thread, %error, "couldn't record what a turn cost"),
        }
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
