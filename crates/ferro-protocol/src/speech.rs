//! Dictation: the user's voice turned into text by a speech model on their own machine.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// The speech model dictation needs, downloaded once on first use.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum SpeechModel {
    /// Not on this machine; `size` is what downloading it takes, in bytes.
    Missing {
        #[ts(type = "number")]
        size: u64,
    },
    Downloading {
        #[ts(type = "number")]
        received: u64,
        #[ts(type = "number")]
        size: u64,
    },
    Ready {
        #[ts(type = "number")]
        size: u64,
    },
    /// The last download failed; downloading again starts over.
    Failed {
        #[ts(type = "number")]
        size: u64,
        message: String,
    },
}

/// A piece of what the microphone heard.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct DictationAudio {
    /// Mono 16 kHz samples, 16-bit little-endian, base64-encoded.
    pub pcm: String,
}

/// What a dictation has heard so far, or all of it once it ends.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct DictationText {
    pub text: String,
}
