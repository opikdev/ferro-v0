//! Turns the user's voice into text on their own machine, with a downloaded speech model.

use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::thread;
use std::time::Duration;

use transcribe_cpp::{
    Model, ParakeetBufferedStreamOptions, RunOptions, Session, StreamExtension, StreamOptions,
};

/// The rate the model hears, in samples a second; audio arrives already at this rate.
pub const SAMPLE_RATE: u32 = 16_000;
/// How long the model stays in memory after the last dictation: it takes about a second to
/// load and half a gigabyte to hold.
const KEPT_LOADED: Duration = Duration::from_mins(5);
/// The live text's lookahead: 1.12 s, the model's balanced point between delay and accuracy.
/// The final text is read again from the whole clip, so this only shapes what shows meanwhile.
const STREAM_LEFT_MS: i32 = 5_600;
const STREAM_CHUNK_MS: i32 = 560;
const STREAM_RIGHT_MS: i32 = 560;

#[derive(Debug, thiserror::Error)]
pub enum SpeechError {
    #[error("no dictation is running")]
    NotListening,
    #[error("the speech engine stopped")]
    Stopped,
    #[error("speech model: {0}")]
    Engine(#[from] transcribe_cpp::Error),
}

/// One dictation at a time, run on a thread of its own that holds the model.
#[derive(Debug, Clone)]
pub struct Recognizer {
    jobs: Sender<Job>,
}

enum Job {
    Start(Sender<Result<(), SpeechError>>),
    Feed(Vec<f32>, Sender<Result<String, SpeechError>>),
    Finish(Sender<Result<String, SpeechError>>),
    Cancel,
}

/// How a dictation ended.
enum Ending {
    Finished(Sender<Result<String, SpeechError>>),
    Cancelled,
    /// A new dictation began before this one ended.
    Restarted(Sender<Result<(), SpeechError>>),
    /// The recognizer was dropped.
    Closed,
}

impl Recognizer {
    /// Starts the thread; the model at `model` loads on the first dictation.
    ///
    /// # Panics
    ///
    /// When the OS can't start a thread, which leaves nothing to recover with.
    #[must_use]
    pub fn spawn(model: PathBuf) -> Self {
        let (jobs, inbox) = mpsc::channel();
        thread::Builder::new()
            .name("speech".to_owned())
            .spawn(move || run(&model, &inbox))
            .expect("the speech thread starts");
        Self { jobs }
    }

    /// Starts listening, ending any dictation still running. Blocks while the model loads.
    pub fn start(&self) -> Result<(), SpeechError> {
        self.ask(Job::Start)
    }

    /// Hears `pcm`, mono samples at [`SAMPLE_RATE`], and returns all the text heard so far;
    /// its last words may still change.
    pub fn feed(&self, pcm: Vec<f32>) -> Result<String, SpeechError> {
        self.ask(|reply| Job::Feed(pcm, reply))
    }

    /// Ends the dictation and returns its text, read again from the whole clip.
    pub fn finish(&self) -> Result<String, SpeechError> {
        self.ask(Job::Finish)
    }

    /// Ends the dictation, discarding what it heard.
    pub fn cancel(&self) {
        self.jobs.send(Job::Cancel).ok();
    }

    fn ask<T>(
        &self,
        job: impl FnOnce(Sender<Result<T, SpeechError>>) -> Job,
    ) -> Result<T, SpeechError> {
        let (reply, answer) = mpsc::channel();
        self.jobs
            .send(job(reply))
            .map_err(|_| SpeechError::Stopped)?;
        answer.recv().map_err(|_| SpeechError::Stopped)?
    }
}

fn run(path: &Path, inbox: &Receiver<Job>) {
    let mut model: Option<Model> = None;
    let mut next = None;
    loop {
        let job = match next.take() {
            Some(job) => job,
            None => match inbox.recv_timeout(KEPT_LOADED) {
                Ok(job) => job,
                Err(RecvTimeoutError::Timeout) => {
                    model = None;
                    continue;
                }
                Err(RecvTimeoutError::Disconnected) => return,
            },
        };
        match job {
            Job::Start(reply) => {
                let session = match model.as_ref() {
                    Some(loaded) => loaded.session(),
                    None => Model::load(path).and_then(|loaded| {
                        let session = loaded.session();
                        model = Some(loaded);
                        session
                    }),
                };
                let mut session = match session {
                    Ok(session) => session,
                    Err(error) => {
                        reply.send(Err(error.into())).ok();
                        continue;
                    }
                };
                match dictate(&mut session, &reply, inbox) {
                    Some((audio, Ending::Finished(reply))) => {
                        reply.send(read_again(&mut session, &audio)).ok();
                    }
                    Some((_, Ending::Restarted(reply))) => next = Some(Job::Start(reply)),
                    Some((_, Ending::Cancelled)) | None => {}
                    Some((_, Ending::Closed)) => return,
                }
            }
            Job::Feed(_, reply) | Job::Finish(reply) => {
                reply.send(Err(SpeechError::NotListening)).ok();
            }
            Job::Cancel => {}
        }
    }
}

/// Streams one dictation until it ends, returning all the audio it heard; `None` when the
/// stream couldn't start, which the start's reply has said.
fn dictate(
    session: &mut Session,
    started: &Sender<Result<(), SpeechError>>,
    inbox: &Receiver<Job>,
) -> Option<(Vec<f32>, Ending)> {
    let options = StreamOptions {
        family: Some(StreamExtension::ParakeetBuffered(
            ParakeetBufferedStreamOptions {
                left_ms: Some(STREAM_LEFT_MS),
                chunk_ms: Some(STREAM_CHUNK_MS),
                right_ms: Some(STREAM_RIGHT_MS),
            },
        )),
        ..StreamOptions::default()
    };
    let mut stream = match session.stream(&RunOptions::default(), &options) {
        Ok(stream) => stream,
        Err(error) => {
            started.send(Err(error.into())).ok();
            return None;
        }
    };
    started.send(Ok(())).ok();
    let mut audio = Vec::new();
    loop {
        let Ok(job) = inbox.recv() else {
            return Some((audio, Ending::Closed));
        };
        match job {
            Job::Feed(pcm, reply) => {
                audio.extend_from_slice(&pcm);
                // The engine refuses an empty feed.
                let fed = if pcm.is_empty() {
                    Ok(())
                } else {
                    stream.feed(&pcm).map(|_| ())
                };
                let heard = fed.map(|()| stream.text().full.trim().to_owned());
                reply.send(heard.map_err(SpeechError::from)).ok();
            }
            Job::Finish(reply) => return Some((audio, Ending::Finished(reply))),
            Job::Cancel => return Some((audio, Ending::Cancelled)),
            Job::Start(reply) => return Some((audio, Ending::Restarted(reply))),
        }
    }
}

/// The whole clip at once: the model sees every word's full context, so it's more accurate
/// than the live text.
fn read_again(session: &mut Session, audio: &[f32]) -> Result<String, SpeechError> {
    if audio.is_empty() {
        return Ok(String::new());
    }
    let transcript = session.run(audio, &RunOptions::default())?;
    Ok(transcript.text.trim().to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    const NO_MODEL: &str = "/no/such/model.gguf";
    /// A tenth of a second of silence.
    const SILENCE: usize = 1_600;

    #[test]
    fn hearing_without_a_dictation_is_refused() {
        let recognizer = Recognizer::spawn(PathBuf::from(NO_MODEL));
        assert!(matches!(
            recognizer.feed(vec![0.0; SILENCE]),
            Err(SpeechError::NotListening)
        ));
        assert!(matches!(
            recognizer.finish(),
            Err(SpeechError::NotListening)
        ));
    }

    #[test]
    fn a_missing_model_fails_the_start_and_the_next_one_can_try_again() {
        let recognizer = Recognizer::spawn(PathBuf::from(NO_MODEL));
        assert!(matches!(recognizer.start(), Err(SpeechError::Engine(_))));
        assert!(matches!(recognizer.start(), Err(SpeechError::Engine(_))));
    }
}
