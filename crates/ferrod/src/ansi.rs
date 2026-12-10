//! Plain text from what a program printed to a terminal.

/// Drops terminal escape sequences, which tools use for colour and cursor moves.
pub(crate) fn strip_escapes(text: &str) -> String {
    let mut plain = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '\u{1b}' {
            plain.push(c);
            continue;
        }
        match chars.next() {
            Some('[') => {
                for c in chars.by_ref() {
                    if ('@'..='~').contains(&c) {
                        break;
                    }
                }
            }
            Some(']') => {
                while let Some(c) = chars.next() {
                    if c == '\u{7}' || (c == '\u{1b}' && chars.next_if_eq(&'\\').is_some()) {
                        break;
                    }
                }
            }
            _ => {}
        }
    }
    plain
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_text_and_drops_colours_and_titles() {
        assert_eq!(
            strip_escapes("\u{1b}[31mfailed\u{1b}[0m \u{1b}]0;title\u{7}ok\u{1b}]8;;url\u{1b}\\"),
            "failed ok"
        );
    }
}
