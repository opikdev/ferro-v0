use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Bumped on any incompatible change to a method or type.
pub const PROTOCOL_VERSION: u32 = 35;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct VersionInfo {
    /// The daemon's crate version.
    pub version: String,
    pub protocol: u32,
    pub pid: u32,
}
