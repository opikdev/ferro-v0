//! The commands and skills each provider reports, as `/` lists them.

use ferro_protocol::AgentCommand;
use serde_json::Value;

/// Claude commands left out: each either changes the session behind Ferro's back, which has its
/// own control for it, or only does something in Claude's terminal.
const CLAUDE_HIDDEN: [&str; 39] = [
    "add-dir",
    "agents",
    "auto-mode-setup",
    "autocompact",
    "clear",
    "color",
    "config",
    "cost",
    "design-consent",
    "design-revoke",
    "doctor",
    "effort",
    "exit",
    "export",
    "extra-usage",
    "fast",
    "feedback",
    "focus",
    "heapdump",
    "hooks",
    "ide",
    "import",
    "insights",
    "list-agents",
    "login",
    "logout",
    "mcp",
    "model",
    "output-style",
    "permissions",
    "reload-plugins",
    "rename",
    "resume",
    "skill-doctor",
    "statusline",
    "team-onboarding",
    "theme",
    "usage-credits",
    "workflow-launch-exec",
];

/// From the `commands` of Claude's `initialize` answer.
pub(crate) fn claude(list: &Value) -> Vec<AgentCommand> {
    entries(list)
        .filter_map(|command| {
            let name = command["name"].as_str()?;
            // Names with a leading `__` are Claude's own plumbing.
            if name.starts_with("__") || CLAUDE_HIDDEN.contains(&name) {
                return None;
            }
            let description = command["description"].as_str().unwrap_or_default();
            // Claude appends where a skill comes from, like " (user)", which the row doesn't need.
            let ending = command["descriptionEnding"].as_str().unwrap_or_default();
            Some(AgentCommand {
                name: name.to_owned(),
                description: description
                    .strip_suffix(ending)
                    .unwrap_or(description)
                    .to_owned(),
                hint: text(&command["argumentHint"]),
                text: format!("/{name}"),
            })
        })
        .collect()
}

/// From Codex's `skills/list` answer: the enabled skills, which a message names with `$`.
pub(crate) fn codex(result: &Value) -> Vec<AgentCommand> {
    entries(&result["data"])
        .flat_map(|folder| entries(&folder["skills"]))
        .filter(|skill| skill["enabled"].as_bool().unwrap_or(true))
        .filter_map(|skill| {
            let name = skill["name"].as_str()?;
            let description = text(&skill["interface"]["shortDescription"])
                .or_else(|| text(&skill["description"]))
                .unwrap_or_default();
            Some(AgentCommand {
                name: name.to_owned(),
                description,
                hint: None,
                text: format!("${name}"),
            })
        })
        .collect()
}

/// From an ACP agent's `available_commands_update`.
pub(crate) fn acp(list: &Value) -> Vec<AgentCommand> {
    entries(list)
        .filter_map(|command| {
            let name = command["name"].as_str()?;
            Some(AgentCommand {
                name: name.to_owned(),
                description: command["description"]
                    .as_str()
                    .unwrap_or_default()
                    .to_owned(),
                hint: text(&command["input"]["hint"]),
                text: format!("/{name}"),
            })
        })
        .collect()
}

fn entries(list: &Value) -> impl Iterator<Item = &Value> {
    list.as_array().into_iter().flatten()
}

/// A string that says something; empty ones count as missing.
fn text(value: &Value) -> Option<String> {
    value
        .as_str()
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(str::to_owned)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn names(commands: &[AgentCommand]) -> Vec<(&str, &str, Option<&str>, &str)> {
        commands
            .iter()
            .map(|command| {
                (
                    command.name.as_str(),
                    command.description.as_str(),
                    command.hint.as_deref(),
                    command.text.as_str(),
                )
            })
            .collect()
    }

    #[test]
    fn claude_leaves_out_what_ferro_controls_and_where_a_skill_comes_from() {
        let list = json!([
            { "name": "review", "description": "Review a PR", "argumentHint": "[pr]" },
            { "name": "tidy", "description": "Tidy up. (user)", "argumentHint": "", "descriptionEnding": " (user)" },
            { "name": "model", "description": "Set the model", "argumentHint": "<model>" },
            { "name": "__remote-workflow", "description": "Internal" },
        ]);
        assert_eq!(
            names(&claude(&list)),
            [
                ("review", "Review a PR", Some("[pr]"), "/review"),
                ("tidy", "Tidy up.", None, "/tidy"),
            ]
        );
    }

    #[test]
    fn codex_lists_enabled_skills_by_their_short_description() {
        let result = json!({ "data": [{ "cwd": "/repo", "skills": [
            { "name": "deploy", "description": "Long text", "enabled": true, "interface": { "shortDescription": "Ship it" } },
            { "name": "lint", "description": "Check style", "enabled": true, "interface": null },
            { "name": "off", "description": "Turned off", "enabled": false },
        ] }] });
        assert_eq!(
            names(&codex(&result)),
            [
                ("deploy", "Ship it", None, "$deploy"),
                ("lint", "Check style", None, "$lint"),
            ]
        );
    }

    #[test]
    fn acp_takes_the_input_hint() {
        let list = json!([
            { "name": "goal", "description": "Run until done", "input": { "hint": "the goal" } },
            { "name": "compact", "description": "Compact now" },
        ]);
        assert_eq!(
            names(&acp(&list)),
            [
                ("goal", "Run until done", Some("the goal"), "/goal"),
                ("compact", "Compact now", None, "/compact"),
            ]
        );
    }
}
