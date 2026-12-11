//! What a terminal printed: text decoded across reads, a bounded scrollback, and the local web
//! addresses a dev server announces.

use crate::ansi::strip_escapes;

/// Output kept per terminal for clients that open it late.
const MAX_SCROLLBACK_BYTES: usize = 512 * 1024;
/// How far back to look for a web address, so one split across reads is still found.
const URL_SEARCH_BYTES: usize = 4096;
/// The addresses a dev server prints for this machine.
const LOCAL_HOSTS: [&str; 5] = ["localhost", "127.0.0.1", "[::1]", "0.0.0.0", "[::]"];
/// Hosts that mean every interface, which a browser can't open, so they become `localhost`.
const ANY_HOSTS: [&str; 2] = ["0.0.0.0", "[::]"];

/// Turns raw bytes into text, holding back a character cut in half by a read.
#[derive(Debug, Default)]
pub(crate) struct Decoder {
    carry: Vec<u8>,
}

impl Decoder {
    pub(crate) fn decode(&mut self, bytes: &[u8]) -> String {
        self.carry.extend_from_slice(bytes);
        let valid = match std::str::from_utf8(&self.carry) {
            // An error with no length is a character still to be completed by the next read.
            Err(error) if error.error_len().is_none() => error.valid_up_to(),
            _ => self.carry.len(),
        };
        let rest = self.carry.split_off(valid);
        let text = String::from_utf8_lossy(&self.carry).into_owned();
        self.carry = rest;
        text
    }
}

/// The tail of a terminal's output, and how much it has printed in all.
#[derive(Debug, Default)]
pub(crate) struct Scrollback {
    text: String,
    end: u64,
}

impl Scrollback {
    /// Adds `text` and returns where it starts in the whole output.
    pub(crate) fn push(&mut self, text: &str) -> u64 {
        let offset = self.end;
        self.text.push_str(text);
        self.end += text.len() as u64;
        if self.text.len() > MAX_SCROLLBACK_BYTES {
            let mut cut = self.text.len() - MAX_SCROLLBACK_BYTES;
            while !self.text.is_char_boundary(cut) {
                cut += 1;
            }
            // Starting at a line keeps a cut escape sequence from garbling the first line drawn.
            if let Some(newline) = self.text[cut..].find('\n') {
                cut += newline + 1;
            }
            self.text.drain(..cut);
        }
        offset
    }

    pub(crate) fn text(&self) -> &str {
        &self.text
    }

    pub(crate) fn end(&self) -> u64 {
        self.end
    }

    /// Forgets the text, as when the program starts again, but keeps counting from where it was.
    pub(crate) fn clear(&mut self) {
        self.text.clear();
    }

    /// The local web addresses in the recent output, ready to open, in the order printed.
    pub(crate) fn local_urls(&self) -> Vec<String> {
        let mut start = self.text.len().saturating_sub(URL_SEARCH_BYTES);
        while !self.text.is_char_boundary(start) {
            start += 1;
        }
        local_urls(&strip_escapes(&self.text[start..]))
    }
}

fn local_urls(text: &str) -> Vec<String> {
    text.split(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | '<' | '>' | '(' | ')'))
        .filter_map(|word| {
            let rest = word
                .strip_prefix("http://")
                .or_else(|| word.strip_prefix("https://"))?;
            let host = LOCAL_HOSTS
                .into_iter()
                .find(|host| rest.starts_with(&format!("{host}:")))?;
            let port = rest[host.len() + 1..]
                .split(|c: char| !c.is_ascii_digit())
                .next()
                .filter(|port| !port.is_empty())?;
            let scheme = if word.starts_with("https") {
                "https"
            } else {
                "http"
            };
            let path = rest[host.len() + 1 + port.len()..].trim_end_matches(['.', ',']);
            let host = if ANY_HOSTS.contains(&host) {
                "localhost"
            } else {
                host
            };
            Some(format!("{scheme}://{host}:{port}{path}"))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn holds_back_a_character_split_across_reads() {
        let mut decoder = Decoder::default();
        let bytes = "→ ok".as_bytes();
        assert_eq!(decoder.decode(&bytes[..1]), "");
        assert_eq!(decoder.decode(&bytes[1..]), "→ ok");
        assert_eq!(decoder.decode(b"\xff!"), "\u{fffd}!");
    }

    #[test]
    fn keeps_only_the_tail_but_counts_everything() {
        let mut scrollback = Scrollback::default();
        let line = format!("{}\n", "x".repeat(1023));
        for _ in 0..600 {
            scrollback.push(&line);
        }
        assert_eq!(scrollback.push("end"), 600 * 1024);
        assert_eq!(scrollback.end(), 600 * 1024 + 3);
        assert!(scrollback.text().len() <= MAX_SCROLLBACK_BYTES);
        assert!(scrollback.text().starts_with('x'));
        assert!(scrollback.text().ends_with("\nend"));
    }

    #[test]
    fn finds_the_address_a_dev_server_prints() {
        let vite = "\u{1b}[32m  ➜\u{1b}[39m  \u{1b}[1mLocal\u{1b}[22m:   \u{1b}[36mhttp://localhost:\u{1b}[1m5173\u{1b}[22m/\u{1b}[39m\n";
        let mut scrollback = Scrollback::default();
        scrollback.push(vite);
        assert_eq!(scrollback.local_urls(), ["http://localhost:5173/"]);

        assert_eq!(
            local_urls("ready - started server on 0.0.0.0:3000, url: http://0.0.0.0:3000."),
            ["http://localhost:3000"]
        );
        assert_eq!(
            local_urls("Serving HTTP on :: port 8000 (http://[::]:8000/) ..."),
            ["http://localhost:8000/"]
        );
        assert_eq!(
            local_urls("Local: http://localhost:5173/ (http://127.0.0.1:8000/)"),
            ["http://localhost:5173/", "http://127.0.0.1:8000/"]
        );
        assert_eq!(
            local_urls("see https://vitejs.dev or http://localhost:"),
            Vec::<String>::new()
        );
    }
}
