//! Files the user attaches to a message, which the agent reads by their path.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::AttachmentId;

/// A file Ferro keeps under `~/.ferro/attachments`: waiting there until its message is sent,
/// then with the thread it went to, until that thread is deleted.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Attachment {
    pub id: AttachmentId,
    /// The file's own name, as the user knew it.
    pub name: String,
    pub path: PathBuf,
    /// In bytes.
    #[ts(type = "number")]
    pub size: u64,
}

/// A file to keep for a message not sent yet.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AddAttachment {
    pub name: String,
    /// The file's bytes, base64-encoded.
    pub data: String,
}
