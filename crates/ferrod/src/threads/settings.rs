//! Settings, and what agents spend against the daily budget.

use ferro_protocol::{Millis, Notice, Settings, Spend, ThreadId};

use super::{ThreadError, Threads};

impl Threads {
    pub(crate) fn settings(&self) -> Result<Settings, ThreadError> {
        Ok(self.store.settings()?)
    }

    pub(crate) fn set_settings(&self, settings: Settings) -> Result<Settings, ThreadError> {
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
}
