use tokio::io::{AsyncRead, AsyncReadExt as _};
use tokio::task::JoinHandle;

/// The most of an agent's stderr kept to explain why it stopped.
const TAIL_BYTES: usize = 4096;

/// Reads `stderr` to its end and keeps only the last few kilobytes: a chatty CLI's whole stream
/// would grow for the session's life.
pub(crate) fn tail(mut stderr: impl AsyncRead + Unpin + Send + 'static) -> JoinHandle<String> {
    tokio::spawn(async move {
        let mut tail = Vec::new();
        let mut chunk = [0; TAIL_BYTES];
        while let Ok(read @ 1..) = stderr.read(&mut chunk).await {
            tail.extend_from_slice(&chunk[..read]);
            let over = tail.len().saturating_sub(TAIL_BYTES);
            tail.drain(..over);
        }
        String::from_utf8_lossy(&tail).trim().to_owned()
    })
}

#[cfg(test)]
mod tests {
    use std::io::Cursor;

    use super::*;

    #[tokio::test]
    async fn keeps_only_the_last_few_kilobytes() {
        let mut text = "x".repeat(100_000);
        text.push_str("\nError: rate limited\n");

        let tail = tail(Cursor::new(text)).await.expect("reads");

        assert!(tail.len() <= TAIL_BYTES, "{}", tail.len());
        assert!(tail.ends_with("Error: rate limited"), "{tail}");
    }
}
