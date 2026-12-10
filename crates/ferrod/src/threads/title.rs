const MAX_CHARS: usize = 60;

/// A thread's title from its first message: the first line with text, cut at a word near
/// `MAX_CHARS`.
pub(crate) fn title(prompt: &str) -> String {
    let line = prompt
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or_default();
    if line.chars().count() <= MAX_CHARS {
        return line.to_owned();
    }
    let cut: String = line.chars().take(MAX_CHARS).collect();
    let cut = cut.rsplit_once(' ').map_or(cut.as_str(), |(head, _)| head);
    format!("{}…", cut.trim_end())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_the_first_line_with_text() {
        assert_eq!(
            title("\n  Fix the login page  \nIt 500s"),
            "Fix the login page"
        );
    }

    #[test]
    fn cuts_a_long_line_at_a_word() {
        let prompt =
            "Rename every reference to the old billing service across the web app and the API";
        assert_eq!(
            title(prompt),
            "Rename every reference to the old billing service across…"
        );
    }

    #[test]
    fn an_empty_prompt_has_an_empty_title() {
        assert_eq!(title(" \n "), "");
    }
}
