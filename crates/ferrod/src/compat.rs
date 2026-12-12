//! Which agent CLI versions work with this Ferro. The list ships with Ferro and is refreshed
//! from Ferro's repository, so a CLI release that breaks Ferro can be named without a new
//! Ferro release.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, RwLock};
use std::time::Duration;

use ferro_protocol::{Fit, Provider};
use serde::Deserialize;
use tokio::process::Command;

/// Where the list is refreshed from: this file on the repository's main branch.
pub const COMPAT_URL: &str =
    "https://raw.githubusercontent.com/opikdev/ferro/main/crates/ferrod/compat.json";
const BUNDLED: &str = include_str!("../compat.json");
const REFRESH_EVERY: Duration = Duration::from_hours(6);
/// curl's own limit, in seconds, so a slow network never holds the refresh open.
const FETCH_SECONDS: &str = "15";

#[derive(Debug, Clone, Deserialize)]
struct List {
    /// An ISO date; a list replaces another only when it's as new or newer.
    updated: String,
    providers: HashMap<Provider, Rule>,
}

#[derive(Debug, Clone, Default, Deserialize)]
struct Rule {
    minimum: Option<String>,
    #[serde(default)]
    broken: Vec<String>,
}

#[derive(Debug)]
pub(crate) struct Compat {
    list: RwLock<List>,
    /// The last list fetched, read at start so an offline start still knows it.
    cache: PathBuf,
}

impl Compat {
    /// The newer of the list Ferro shipped with and the last one fetched.
    pub(crate) fn load(cache: PathBuf) -> Self {
        let bundled: List = serde_json::from_str(BUNDLED).expect("the bundled list parses");
        let fetched = std::fs::read_to_string(&cache)
            .ok()
            .and_then(|text| serde_json::from_str::<List>(&text).ok());
        let list = match fetched {
            Some(fetched) if fetched.updated >= bundled.updated => fetched,
            _ => bundled,
        };
        Self {
            list: RwLock::new(list),
            cache,
        }
    }

    pub(crate) fn fit(&self, provider: Provider, version: Option<&str>) -> Fit {
        let list = self.list.read().expect("lock poisoned");
        match (list.providers.get(&provider), version) {
            (Some(rule), Some(version)) => fit_of(rule, version),
            _ => Fit::Works,
        }
    }

    /// Fetches the list now and every few hours after.
    pub(crate) fn keep_fresh(self: Arc<Self>, url: String) {
        tokio::spawn(async move {
            let mut every = tokio::time::interval(REFRESH_EVERY);
            loop {
                every.tick().await;
                self.refresh(&url).await;
            }
        });
    }

    async fn refresh(&self, url: &str) {
        let fetched = Command::new("curl")
            .args(["-fsSL", "--max-time", FETCH_SECONDS, url])
            .kill_on_drop(true)
            .output()
            .await;
        let text = match fetched {
            Ok(output) if output.status.success() => output.stdout,
            Ok(output) => {
                tracing::warn!(status = %output.status, "couldn't fetch the compatibility list");
                return;
            }
            Err(error) => {
                tracing::warn!(%error, "couldn't fetch the compatibility list");
                return;
            }
        };
        let list: List = match serde_json::from_slice(&text) {
            Ok(list) => list,
            Err(error) => {
                tracing::warn!(%error, "the fetched compatibility list doesn't parse");
                return;
            }
        };
        {
            let mut current = self.list.write().expect("lock poisoned");
            if list.updated < current.updated {
                return;
            }
            *current = list;
        }
        if let Err(error) = tokio::fs::write(&self.cache, &text).await {
            tracing::warn!(%error, "couldn't keep the compatibility list");
        }
    }
}

fn fit_of(rule: &Rule, version: &str) -> Fit {
    if rule.broken.iter().any(|broken| broken == version) {
        return Fit::Broken;
    }
    match &rule.minimum {
        Some(minimum) if older(version, minimum) => Fit::TooOld {
            minimum: minimum.clone(),
        },
        _ => Fit::Works,
    }
}

/// Whether `version` comes before `than`, by numbered parts; one that isn't numbered isn't.
fn older(version: &str, than: &str) -> bool {
    let parts = |text: &str| -> Option<Vec<u64>> {
        text.split('.').map(|part| part.parse().ok()).collect()
    };
    match (parts(version), parts(than)) {
        (Some(version), Some(than)) => version < than,
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rule(minimum: &str, broken: &[&str]) -> Rule {
        Rule {
            minimum: Some(minimum.to_owned()),
            broken: broken.iter().map(|each| (*each).to_owned()).collect(),
        }
    }

    #[test]
    fn rates_a_version_against_the_minimum_and_known_breakages() {
        let rule = rule("2.1.0", &["2.1.300"]);
        assert_eq!(fit_of(&rule, "2.1.345"), Fit::Works);
        assert_eq!(fit_of(&rule, "2.1.0"), Fit::Works);
        assert_eq!(fit_of(&rule, "2.1.300"), Fit::Broken);
        assert_eq!(
            fit_of(&rule, "2.0.99"),
            Fit::TooOld {
                minimum: "2.1.0".to_owned()
            }
        );
    }

    #[test]
    fn compares_versions_by_number_not_by_text() {
        assert!(older("0.99.0", "0.170.0"));
        assert!(!older("0.177.1", "0.170.0"));
        assert!(older("1.5", "1.5.0"));
        assert!(!older("nightly", "1.0.0"));
    }

    #[test]
    fn the_bundled_list_names_every_provider() {
        let list: List = serde_json::from_str(BUNDLED).expect("parses");
        for provider in Provider::ALL {
            assert!(list.providers.contains_key(&provider), "{provider:?}");
        }
    }

    #[test]
    fn a_fetched_list_older_than_the_bundled_one_is_ignored() {
        let dir = tempfile::tempdir().expect("a folder");
        let cache = dir.path().join("compat.json");
        let stale = r#"{"updated":"2000-01-01","providers":{"claude":{"minimum":"99.0.0"}}}"#;
        std::fs::write(&cache, stale).expect("writes");
        let compat = Compat::load(cache);
        assert_eq!(compat.fit(Provider::Claude, Some("2.1.0")), Fit::Works);
    }
}
