//! Agents' files: a `---` fenced header of flat `key: value` lines, then the
//! instructions. The same shape as Claude Code's agent files, so they read familiar.

use std::path::{Path, PathBuf};

use ferro_protocol::{Effort, Provider};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;

/// Where a project keeps its agents, from its folder.
pub(crate) const PROJECT_DIR: &str = ".ferro/agents";
/// Where the user keeps their own, in Ferro's folder.
pub(crate) const PERSONAL_DIR: &str = "agents";
const EXTENSION: &str = "md";
const FENCE: &str = "---";
pub(crate) const MAX_NAME_CHARS: usize = 40;
pub(crate) const MAX_DESCRIPTION_CHARS: usize = 200;
pub(crate) const MAX_INSTRUCTIONS_BYTES: usize = 24 * 1024;
/// More files than this in one folder are left unread.
const MAX_FILES: usize = 100;

/// An agent as its file says it.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub(crate) struct Definition {
    pub(crate) name: String,
    pub(crate) description: String,
    pub(crate) instructions: String,
    pub(crate) provider: Option<Provider>,
    pub(crate) model: Option<String>,
    pub(crate) effort: Option<Effort>,
    pub(crate) color: Option<String>,
}

/// The definition in `text`, or `None` without a header that names it.
pub(crate) fn parse(text: &str) -> Option<Definition> {
    let rest = text.trim_start_matches('\u{feff}').strip_prefix(FENCE)?;
    let (header, body) = rest.split_once(&format!("\n{FENCE}"))?;
    let mut definition = Definition {
        instructions: body
            .split_once('\n')
            .map_or("", |(_, body)| body)
            .trim()
            .to_string(),
        ..Definition::default()
    };
    for line in header.lines() {
        let Some((key, value)) = line.split_once(':') else {
            continue;
        };
        let value = unquoted(value.trim());
        let text = (!value.is_empty()).then(|| value.to_string());
        match key.trim() {
            "name" => definition.name = value.to_string(),
            "description" => definition.description = value.to_string(),
            // `runtime` is what files written before providers were named that call it.
            "provider" | "runtime" => definition.provider = text.as_deref().and_then(named),
            "model" => definition.model = text,
            "effort" => definition.effort = text.as_deref().and_then(named),
            "color" => definition.color = text,
            _ => {}
        }
    }
    (!definition.name.is_empty()).then_some(definition)
}

/// The file for `definition`, which `parse` reads back the same.
pub(crate) fn render(definition: &Definition) -> String {
    let mut header = vec![
        format!("name: {}", one_line(&definition.name)),
        format!("description: {}", one_line(&definition.description)),
    ];
    let optional = [
        ("provider", definition.provider.as_ref().and_then(name_of)),
        ("model", definition.model.clone()),
        ("effort", definition.effort.as_ref().and_then(name_of)),
        ("color", definition.color.clone()),
    ];
    for (key, value) in optional {
        if let Some(value) = value.filter(|value| !value.is_empty()) {
            header.push(format!("{key}: {}", one_line(&value)));
        }
    }
    format!(
        "{FENCE}\n{}\n{FENCE}\n{}\n",
        header.join("\n"),
        definition.instructions.trim()
    )
}

/// The file an agent is kept in: its name in lowercase words joined by dashes.
pub(crate) fn file_name(name: &str) -> String {
    let words: Vec<String> = name
        .split(|char: char| !char.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .map(str::to_lowercase)
        .collect();
    let stem = if words.is_empty() {
        "agent".to_string()
    } else {
        words.join("-")
    };
    format!("{stem}.{EXTENSION}")
}

/// Each agent file in `dir` with its text, by file name. A missing folder has none.
pub(crate) async fn files(dir: &Path) -> Vec<(PathBuf, String)> {
    let Ok(mut entries) = tokio::fs::read_dir(dir).await else {
        return Vec::new();
    };
    let mut found = Vec::new();
    while let Ok(Some(entry)) = entries.next_entry().await {
        let path = entry.path();
        if path.extension().and_then(|extension| extension.to_str()) != Some(EXTENSION) {
            continue;
        }
        if let Ok(text) = tokio::fs::read_to_string(&path).await {
            found.push((path, text));
        }
        if found.len() == MAX_FILES {
            break;
        }
    }
    found.sort_by(|(a, _), (b, _)| a.cmp(b));
    found
}

fn one_line(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn unquoted(value: &str) -> &str {
    ['"', '\'']
        .iter()
        .find_map(|quote| value.strip_prefix(*quote)?.strip_suffix(*quote))
        .unwrap_or(value)
}

/// An enum by the name it has in the protocol, such as `claude` or `xHigh`.
fn named<T: DeserializeOwned>(text: &str) -> Option<T> {
    serde_json::from_value(Value::String(text.to_string())).ok()
}

fn name_of<T: Serialize>(value: &T) -> Option<String> {
    serde_json::to_value(value)
        .ok()?
        .as_str()
        .map(str::to_string)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_reads_back_as_it_was_written() {
        let definition = Definition {
            name: "Copywriter".into(),
            description: "Product copy: plain words".into(),
            instructions: "Write plainly.\n\n- Sentence case.".into(),
            provider: Some(Provider::Codex),
            model: Some("gpt-5.5".into()),
            effort: Some(Effort::XHigh),
            color: Some("amber".into()),
        };
        assert_eq!(parse(&render(&definition)), Some(definition));
    }

    #[test]
    fn a_hand_written_file_reads_with_quotes_and_unknown_keys() {
        let text = "---\nname: \"Test writer\"\ndescription: Tests first\ntools: Read\neffort: \
                    wild\n---\nCover the edges.\n";
        let definition = parse(text).expect("it names an agent");
        assert_eq!(definition.name, "Test writer");
        assert_eq!(definition.effort, None);
        assert_eq!(definition.instructions, "Cover the edges.");
    }

    #[test]
    fn a_file_from_before_providers_still_names_its_provider() {
        let definition = parse("---\nname: Old\nruntime: codex\n---\nbody").expect("an agent");
        assert_eq!(definition.provider, Some(Provider::Codex));
    }

    #[test]
    fn a_file_without_a_name_is_not_an_agent() {
        assert_eq!(parse("---\ndescription: x\n---\nbody"), None);
        assert_eq!(parse("just text"), None);
    }

    #[test]
    fn names_become_plain_file_names() {
        assert_eq!(file_name("Docs & API writer"), "docs-api-writer.md");
        assert_eq!(file_name("../.."), "agent.md");
    }
}
