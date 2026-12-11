//! Runs the real model on a spoken clip. The model is half a gigabyte, so this runs on demand:
//! `FERRO_SPEECH_MODEL=<model.gguf> FERRO_SPEECH_CLIP=<16 kHz 16-bit wav> cargo test -p
//! ferro-speech -- --ignored`. `say -o clip.wav --data-format=LEI16@16000 "…"` makes a clip.

use std::path::PathBuf;

use ferro_speech::{Recognizer, SAMPLE_RATE};

const MODEL_ENV: &str = "FERRO_SPEECH_MODEL";
const CLIP_ENV: &str = "FERRO_SPEECH_CLIP";
/// What the app sends at a time: a fifth of a second.
const PIECE: usize = SAMPLE_RATE as usize / 5;

#[test]
#[ignore = "needs the downloaded model and a spoken clip"]
fn a_spoken_clip_comes_back_as_its_words() {
    let model = PathBuf::from(std::env::var(MODEL_ENV).expect("FERRO_SPEECH_MODEL is set"));
    let clip = std::fs::read(std::env::var(CLIP_ENV).expect("FERRO_SPEECH_CLIP is set"))
        .expect("the clip reads");
    let recognizer = Recognizer::spawn(model);

    recognizer.start().expect("listening");
    let mut live = String::new();
    for piece in samples(&clip).chunks(PIECE) {
        live = recognizer.feed(piece.to_vec()).expect("heard");
    }
    let text = recognizer.finish().expect("finished");

    println!("live: {live}\nfinal: {text}");
    let words = text.to_lowercase();
    for word in ["rename", "settings", "preferences", "theme picker"] {
        assert!(words.contains(word), "{word:?} missing from {text:?}");
    }
}

/// The samples of a 16-bit mono wav, as floats.
fn samples(wav: &[u8]) -> Vec<f32> {
    let data = wav
        .windows(4)
        .position(|window| window == b"data")
        .expect("the clip has a data chunk")
        + 8;
    wav[data..]
        .as_chunks::<2>()
        .0
        .iter()
        .map(|&pair| f32::from(i16::from_le_bytes(pair)) / f32::from(i16::MAX))
        .collect()
}
