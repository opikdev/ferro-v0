use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{Millis, ProjectId};

/// A git repository the user added; tasks branch off it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: ProjectId,
    /// The repository folder's name.
    pub name: String,
    /// The repository's top folder.
    pub path: PathBuf,
    /// The branch new tasks start from.
    pub default_branch: String,
    pub added_at: Millis,
}
