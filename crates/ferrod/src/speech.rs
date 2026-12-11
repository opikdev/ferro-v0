//! Dictation: the speech model's download, and the recognizer that runs it.

use std::fmt::Write;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use ferro_protocol::{Notice, RpcError, SpeechModel};
use ferro_speech::{Recognizer, SpeechError};
use sha2::{Digest, Sha256};
use tokio::process::Command;
use tokio::sync::broadcast;

/// Parakeet Unified English, the model Hex uses: it writes while you talk, and makes the
/// fewest mistakes of the English models. `Q5_K_M` is as accurate as the larger builds.
pub(crate) const PARAKEET: Source = Source {
    url: "https://huggingface.co/handy-computer/parakeet-unified-en-0.6b-gguf/resolve/main/parakeet-unified-en-0.6b-Q5_K_M.gguf",
    file: "parakeet-unified-en-0.6b-Q5_K_M.gguf",
    size: 540_795_264,
    sha256: "f9def6f9b4e83ab7d006df3e1b676dfa1f973a3b6da232a9c99fcaa66bcd2836",
};
/// How often a download reports how far it got.
const PROGRESS_EVERY: Duration = Duration::from_millis(500);
const HASH_BUFFER: usize = 1 << 20;
const PART_EXTENSION: &str = "part";

/// Where a model downloads from, and how to know the download is whole.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Source {
    pub(crate) url: &'static str,
    pub(crate) file: &'static str,
    pub(crate) size: u64,
    pub(crate) sha256: &'static str,
}

#[derive(Debug, thiserror::Error)]
pub(crate) enum DictationError {
    #[error("the speech model isn't downloaded")]
    NoModel,
    #[error("audio must be base64-encoded 16-bit samples")]
    BadAudio,
    #[error(transparent)]
    Speech(#[from] SpeechError),
}

impl From<DictationError> for RpcError {
    fn from(error: DictationError) -> Self {
        Self::server(error.to_string())
    }
}

/// A download in flight or the reason the last one failed; neither shows on disk.
#[derive(Debug, Clone)]
enum Fetch {
    Idle,
    Running { received: u64 },
    Failed(String),
}

pub(crate) struct Speech {
    source: Source,
    model: PathBuf,
    fetch: Mutex<Fetch>,
    recognizer: Recognizer,
    notices: broadcast::Sender<Notice>,
}

impl Speech {
    pub(crate) fn new(models: &Path, source: Source, notices: broadcast::Sender<Notice>) -> Self {
        let model = models.join(source.file);
        Self {
            source,
            recognizer: Recognizer::spawn(model.clone()),
            model,
            fetch: Mutex::new(Fetch::Idle),
            notices,
        }
    }

    pub(crate) fn model(&self) -> SpeechModel {
        let size = self.source.size;
        match &*self.fetch.lock().expect("speech lock") {
            Fetch::Running { received } => SpeechModel::Downloading {
                received: *received,
                size,
            },
            _ if self.model.is_file() => SpeechModel::Ready { size },
            Fetch::Failed(message) => SpeechModel::Failed {
                size,
                message: message.clone(),
            },
            Fetch::Idle => SpeechModel::Missing { size },
        }
    }

    /// Starts the download unless the model is here or on its way.
    pub(crate) fn download(self: &Arc<Self>) -> SpeechModel {
        {
            let mut fetch = self.fetch.lock().expect("speech lock");
            if matches!(*fetch, Fetch::Running { .. }) || self.model.is_file() {
                drop(fetch);
                return self.model();
            }
            *fetch = Fetch::Running { received: 0 };
        }
        let speech = Arc::clone(self);
        tokio::spawn(async move {
            let outcome = speech.fetch().await;
            *speech.fetch.lock().expect("speech lock") = match outcome {
                Ok(()) => Fetch::Idle,
                Err(error) => {
                    tracing::warn!(%error, "speech model download failed");
                    Fetch::Failed(error.to_string())
                }
            };
            speech.announce();
        });
        self.announce();
        self.model()
    }

    /// Deletes the model; refused while it downloads, which keeps its state.
    pub(crate) fn remove(&self) -> io::Result<SpeechModel> {
        if matches!(
            *self.fetch.lock().expect("speech lock"),
            Fetch::Idle | Fetch::Failed(_)
        ) {
            self.recognizer.cancel();
            match std::fs::remove_file(&self.model) {
                Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error),
                _ => {}
            }
            *self.fetch.lock().expect("speech lock") = Fetch::Idle;
            self.announce();
        }
        Ok(self.model())
    }

    pub(crate) async fn start(&self) -> Result<(), DictationError> {
        if !self.model.is_file() {
            return Err(DictationError::NoModel);
        }
        let recognizer = self.recognizer.clone();
        Ok(blocking(move || recognizer.start()).await?)
    }

    pub(crate) async fn feed(&self, pcm: &str) -> Result<String, DictationError> {
        let samples = samples(pcm)?;
        let recognizer = self.recognizer.clone();
        Ok(blocking(move || recognizer.feed(samples)).await?)
    }

    pub(crate) async fn finish(&self) -> Result<String, DictationError> {
        let recognizer = self.recognizer.clone();
        Ok(blocking(move || recognizer.finish()).await?)
    }

    pub(crate) fn cancel(&self) {
        self.recognizer.cancel();
    }

    fn announce(&self) {
        self.notices.send(Notice::SpeechUpdated(self.model())).ok();
    }

    /// Downloads beside the model, checks the file is whole, then puts it in place.
    async fn fetch(&self) -> io::Result<()> {
        let part = self.model.with_extension(PART_EXTENSION);
        if let Some(models) = self.model.parent() {
            tokio::fs::create_dir_all(models).await?;
        }
        let result = self.fetch_to(&part).await;
        if result.is_err() {
            tokio::fs::remove_file(&part).await.ok();
        }
        result
    }

    async fn fetch_to(&self, part: &Path) -> io::Result<()> {
        let mut curl = Command::new("curl")
            .args([
                "--fail",
                "--location",
                "--silent",
                "--show-error",
                "--output",
            ])
            .arg(part)
            .arg(self.source.url)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .spawn()?;
        let mut ticks = tokio::time::interval(PROGRESS_EVERY);
        let status = loop {
            tokio::select! {
                status = curl.wait() => break status?,
                _ = ticks.tick() => self.progress(part).await,
            }
        };
        if !status.success() {
            let mut stderr = String::new();
            if let Some(mut pipe) = curl.stderr.take() {
                tokio::io::AsyncReadExt::read_to_string(&mut pipe, &mut stderr)
                    .await
                    .ok();
            }
            return Err(io::Error::other(format!(
                "couldn't download the speech model: {}",
                stderr.trim()
            )));
        }
        let source = self.source;
        let whole = part.to_path_buf();
        tokio::task::spawn_blocking(move || check(&whole, source))
            .await
            .map_err(io::Error::other)??;
        tokio::fs::rename(part, &self.model).await
    }

    async fn progress(&self, part: &Path) {
        let Ok(metadata) = tokio::fs::metadata(part).await else {
            return;
        };
        let received = metadata.len();
        let moved = {
            let mut fetch = self.fetch.lock().expect("speech lock");
            match &mut *fetch {
                Fetch::Running { received: was } if *was != received => {
                    *was = received;
                    true
                }
                _ => false,
            }
        };
        if moved {
            self.announce();
        }
    }
}

/// Fails unless the file at `path` is the one `source` names, byte for byte.
fn check(path: &Path, source: Source) -> io::Result<()> {
    let mut file = std::fs::File::open(path)?;
    let size = file.metadata()?.len();
    if size != source.size {
        return Err(io::Error::other(format!(
            "the speech model downloaded {size} bytes, not {}",
            source.size
        )));
    }
    let mut hasher = Sha256::new();
    let mut buffer = vec![0; HASH_BUFFER];
    loop {
        let read = file.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    let digest = hasher
        .finalize()
        .iter()
        .fold(String::new(), |mut hex, byte| {
            write!(hex, "{byte:02x}").expect("a String takes any text");
            hex
        });
    if digest != source.sha256 {
        return Err(io::Error::other(
            "the speech model downloaded damaged; try again",
        ));
    }
    Ok(())
}

/// 16-bit little-endian samples, as floats.
fn samples(pcm: &str) -> Result<Vec<f32>, DictationError> {
    let bytes = STANDARD.decode(pcm).map_err(|_| DictationError::BadAudio)?;
    if bytes.len() % 2 != 0 {
        return Err(DictationError::BadAudio);
    }
    Ok(bytes
        .as_chunks::<2>()
        .0
        .iter()
        .map(|&pair| f32::from(i16::from_le_bytes(pair)) / f32::from(i16::MAX))
        .collect())
}

/// The recognizer blocks while the model works, so it runs off the async threads.
async fn blocking<T: Send + 'static>(
    job: impl FnOnce() -> Result<T, SpeechError> + Send + 'static,
) -> Result<T, SpeechError> {
    tokio::task::spawn_blocking(job)
        .await
        .map_err(|_| SpeechError::Stopped)?
}

#[cfg(test)]
mod tests {
    use super::*;

    const CONTENT: &[u8] = b"a speech model";
    /// SHA-256 of `CONTENT`.
    const CONTENT_SHA256: &str = "b63d479bfb86918bb3cfe821abdb6a400852fe70df81f55b8077f27f6b374225";

    #[test]
    fn audio_becomes_samples_and_junk_is_refused() {
        let pcm = STANDARD.encode([0x00, 0x00, 0xff, 0x7f, 0x01, 0x80]);
        assert_eq!(samples(&pcm).expect("samples"), [0.0, 1.0, -1.0]);
        assert!(matches!(
            samples(&STANDARD.encode([0x00])),
            Err(DictationError::BadAudio)
        ));
        assert!(matches!(
            samples("not base64!"),
            Err(DictationError::BadAudio)
        ));
    }

    #[test]
    fn a_whole_download_passes_the_check_and_a_damaged_one_fails_it() {
        let dir = tempfile::tempdir().expect("a temp dir");
        let path = dir.path().join("model.gguf");
        std::fs::write(&path, CONTENT).expect("written");
        let source = Source {
            url: "",
            file: "model.gguf",
            size: CONTENT.len() as u64,
            sha256: CONTENT_SHA256,
        };
        check(&path, source).expect("whole");

        std::fs::write(&path, b"a speech modem").expect("written");
        assert!(check(&path, source).is_err(), "same size, other bytes");
        std::fs::write(&path, b"short").expect("written");
        assert!(check(&path, source).is_err(), "other size");
    }

    /// A source served from a local file, as `curl` reads `file://` addresses.
    fn local_source(dir: &Path, content: &[u8], sha256: &'static str) -> Source {
        let served = dir.join("served.gguf");
        std::fs::write(&served, content).expect("written");
        Source {
            url: String::leak(format!("file://{}", served.display())),
            file: "model.gguf",
            size: CONTENT.len() as u64,
            sha256,
        }
    }

    async fn settled(speech: &Arc<Speech>) -> SpeechModel {
        let mut updates = speech.notices.subscribe();
        loop {
            let model = speech.model();
            if !matches!(model, SpeechModel::Downloading { .. }) {
                return model;
            }
            updates.recv().await.expect("an update");
        }
    }

    #[tokio::test]
    async fn a_download_makes_the_model_ready_and_removing_it_makes_it_missing() {
        let dir = tempfile::tempdir().expect("a temp dir");
        let source = local_source(dir.path(), CONTENT, CONTENT_SHA256);
        let models = dir.path().join("models");
        let (notices, _) = broadcast::channel(16);
        let speech = Arc::new(Speech::new(&models, source, notices));
        assert_eq!(speech.model(), SpeechModel::Missing { size: 14 });

        speech.download();
        assert_eq!(settled(&speech).await, SpeechModel::Ready { size: 14 });
        assert_eq!(
            std::fs::read(models.join("model.gguf")).expect("kept"),
            CONTENT
        );

        assert_eq!(
            speech.remove().expect("removed"),
            SpeechModel::Missing { size: 14 }
        );
        assert!(!models.join("model.gguf").exists());
    }

    #[tokio::test]
    async fn a_damaged_download_fails_and_leaves_nothing_behind() {
        let dir = tempfile::tempdir().expect("a temp dir");
        let source = local_source(dir.path(), b"a speech modem", CONTENT_SHA256);
        let models = dir.path().join("models");
        let (notices, _) = broadcast::channel(16);
        let speech = Arc::new(Speech::new(&models, source, notices));

        speech.download();
        assert!(matches!(settled(&speech).await, SpeechModel::Failed { .. }));
        assert_eq!(std::fs::read_dir(&models).expect("listed").count(), 0);
        assert!(matches!(speech.start().await, Err(DictationError::NoModel)));
    }
}
