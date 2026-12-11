//! A project's tile: a colour and one or two letters, picked so no two projects look alike.

use ferro_protocol::ProjectColor;

/// The most letters a tile holds; more don't fit at 16 px.
pub(crate) const MAX_LETTERS: usize = 2;
/// Shown when a name has no letter or digit to take.
const FALLBACK: char = 'P';

/// A tile for a new project named `name`, next to the tiles projects already have. Existing
/// tiles never change, so the new one does the moving out of the way.
pub(crate) fn choose(name: &str, taken: &[(ProjectColor, String)]) -> (ProjectColor, String) {
    (least_used(taken), letters(name, taken))
}

/// The colour fewest projects have, the earliest in the palette on a tie.
fn least_used(taken: &[(ProjectColor, String)]) -> ProjectColor {
    ProjectColor::ALL
        .into_iter()
        .min_by_key(|color| taken.iter().filter(|(used, _)| used == color).count())
        .unwrap_or(ProjectColor::Sky)
}

/// The first letter, else two that no other project shows: the first two words' initials, then
/// the first letter with each later one in turn, then the first letter with a number.
fn letters(name: &str, taken: &[(ProjectColor, String)]) -> String {
    let free = |candidate: &String| taken.iter().all(|(_, used)| used != candidate);
    let words: Vec<Vec<char>> = name
        .split(|char: char| !char.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .map(|word| word.chars().collect())
        .collect();
    let Some(first) = words.first().and_then(|word| word.first()).copied() else {
        return FALLBACK.to_string();
    };
    let lead = first.to_uppercase().collect::<String>();
    let mut candidates = vec![lead.clone()];
    if let Some(second) = words.get(1).and_then(|word| word.first()) {
        candidates.push(format!("{lead}{}", second.to_uppercase()));
    }
    let rest = words.iter().flatten().skip(1);
    candidates.extend(rest.map(|later| format!("{lead}{}", later.to_lowercase())));
    candidates.extend((2..=9).map(|number| format!("{lead}{number}")));
    candidates.into_iter().find(free).unwrap_or(lead)
}

/// The user's own letters, tidied: trimmed, at most two, the first capitalised. `None` when
/// nothing is left to show.
pub(crate) fn tidy_letters(typed: &str) -> Option<String> {
    let mut chars = typed.trim().chars().filter(|char| !char.is_whitespace());
    let first = chars.next()?;
    let mut letters: String = first.to_uppercase().collect();
    letters.extend(chars.take(MAX_LETTERS - 1));
    Some(letters)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tiles(list: &[(ProjectColor, &str)]) -> Vec<(ProjectColor, String)> {
        list.iter()
            .map(|(color, letters)| (*color, (*letters).to_owned()))
            .collect()
    }

    #[test]
    fn a_second_project_with_the_same_first_letter_gets_two_letters_and_another_colour() {
        let taken = tiles(&[(ProjectColor::Sky, "A")]);

        assert_eq!(
            choose("app", &taken),
            (ProjectColor::Amber, "Ap".to_owned())
        );
    }

    #[test]
    fn two_word_names_take_their_initials_before_later_letters() {
        let taken = tiles(&[(ProjectColor::Sky, "A")]);

        assert_eq!(letters("acme-web", &taken), "AW");
    }

    #[test]
    fn letters_skip_every_pair_already_shown() {
        let taken = tiles(&[
            (ProjectColor::Sky, "A"),
            (ProjectColor::Amber, "Ap"),
            (ProjectColor::Violet, "Ap"),
        ]);

        assert_eq!(letters("app", &taken), "A2");
    }

    #[test]
    fn the_first_project_gets_the_first_colour_and_its_initial() {
        assert_eq!(choose("ferro", &[]), (ProjectColor::Sky, "F".to_owned()));
    }

    #[test]
    fn a_name_without_letters_still_gets_a_tile() {
        assert_eq!(letters("---", &[]), "P");
    }

    #[test]
    fn typed_letters_are_trimmed_to_two_with_the_first_capitalised() {
        assert_eq!(tidy_letters("  web  "), Some("We".to_owned()));
        assert_eq!(tidy_letters("   "), None);
    }
}
