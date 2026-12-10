use serde_json::Value;

use ferro_protocol::{Tool, ToolKind, output_tail};

/// Claude starts a failed command's result with this, then the exit code.
const EXIT_CODE: &str = "Exit code ";

/// Fills `tool` in from its result: what it printed, how it exited, what it changed.
/// `text` is the result as the model saw it, `structured` Claude's `tool_use_result`.
/// Returns whether the tool was interrupted rather than finished.
pub(super) fn fill(tool: &mut Tool, text: &str, failed: bool, structured: &Value) -> bool {
    match tool.kind {
        ToolKind::Command => return command(tool, text, failed, structured),
        ToolKind::Edit { .. } => edit(tool, structured),
        ToolKind::Agent { .. } => {
            tool.model = structured
                .get("resolvedModel")
                .and_then(Value::as_str)
                .map(str::to_string);
        }
        // A read's result is the file itself, which the Files card shows better.
        ToolKind::Read => {}
        ToolKind::Search | ToolKind::Web | ToolKind::Mcp | ToolKind::Other => {
            tool.output = Some(output_tail(text)).filter(|output| !output.is_empty());
        }
    }
    if failed && tool.output.is_none() {
        tool.output = Some(output_tail(text)).filter(|output| !output.is_empty());
    }
    false
}

fn command(tool: &mut Tool, text: &str, failed: bool, structured: &Value) -> bool {
    let field = |key: &str| {
        structured
            .get(key)
            .and_then(Value::as_str)
            .unwrap_or_default()
    };
    let printed = [field("stdout"), field("stderr")]
        .into_iter()
        .map(str::trim_end)
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("\n");
    let (code, rest) = exit_code(text);
    let output = if printed.is_empty() { rest } else { &printed };
    tool.output = Some(output_tail(output)).filter(|output| !output.is_empty());
    tool.exit_code = match code {
        Some(code) => Some(code),
        None if failed => None,
        None => Some(0),
    };
    structured
        .get("interrupted")
        .and_then(Value::as_bool)
        .unwrap_or(false)
}

/// The exit code a failed command's result starts with, and the text after it.
fn exit_code(text: &str) -> (Option<i32>, &str) {
    let Some(rest) = text.strip_prefix(EXIT_CODE) else {
        return (None, text);
    };
    let (code, rest) = rest.split_once('\n').unwrap_or((rest, ""));
    (code.trim().parse().ok(), rest)
}

/// The edit as a unified diff, from Claude's patch hunks; a new file is every line added.
fn edit(tool: &mut Tool, structured: &Value) {
    let path = structured
        .get("filePath")
        .and_then(Value::as_str)
        .or(tool.path.as_deref())
        .unwrap_or_default()
        .to_string();
    let hunks = structured
        .get("structuredPatch")
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice);
    let mut lines = Vec::new();
    if hunks.is_empty() {
        let created = structured.get("type").and_then(Value::as_str) == Some("create");
        let Some(content) = structured.get("content").and_then(Value::as_str) else {
            return;
        };
        if !created {
            return;
        }
        let count = content.lines().count();
        lines.push(format!("@@ -0,0 +1,{count} @@"));
        lines.extend(content.lines().map(|line| format!("+{line}")));
    }
    for hunk in hunks {
        let number = |key: &str| hunk.get(key).and_then(Value::as_u64).unwrap_or_default();
        lines.push(format!(
            "@@ -{},{} +{},{} @@",
            number("oldStart"),
            number("oldLines"),
            number("newStart"),
            number("newLines"),
        ));
        lines.extend(
            hunk.get("lines")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .map(str::to_string),
        );
    }
    let added = count(&lines, '+');
    let removed = count(&lines, '-');
    tool.kind = ToolKind::Edit { added, removed };
    // Git's a/ and b/ prefixes only make sense on paths inside the repository.
    let (old, new) = if path.starts_with('/') {
        (path.clone(), path)
    } else {
        (format!("a/{path}"), format!("b/{path}"))
    };
    tool.diff = Some(format!("--- {old}\n+++ {new}\n{}", lines.join("\n")));
}

fn count(lines: &[String], sign: char) -> u32 {
    let lines = lines.iter().filter(|line| line.starts_with(sign)).count();
    u32::try_from(lines).unwrap_or(u32::MAX)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_command_keeps_what_it_printed_and_how_it_exited() {
        let mut ok = Tool::new(ToolKind::Command, "ls");
        let structured = json!({"stdout": "a.txt\nb.txt", "stderr": "", "interrupted": false});
        assert!(!fill(&mut ok, "a.txt\nb.txt", false, &structured));
        assert_eq!(ok.output.as_deref(), Some("a.txt\nb.txt"));
        assert_eq!(ok.exit_code, Some(0));

        let mut failed = Tool::new(ToolKind::Command, "pytest");
        fill(&mut failed, "Exit code 2\n1 failed", true, &Value::Null);
        assert_eq!(failed.output.as_deref(), Some("1 failed"));
        assert_eq!(failed.exit_code, Some(2));
    }

    #[test]
    fn a_stopped_command_says_it_was_interrupted() {
        let mut tool = Tool::new(ToolKind::Command, "sleep 90");
        let structured = json!({"stdout": "", "stderr": "", "interrupted": true});
        assert!(fill(&mut tool, "", false, &structured));
    }

    #[test]
    fn an_edit_becomes_a_diff_with_true_line_counts() {
        let mut tool = Tool::new(
            ToolKind::Edit {
                added: 9,
                removed: 9,
            },
            "calc.py",
        );
        let structured = json!({
            "filePath": "/w/calc.py",
            "structuredPatch": [{"oldStart": 2, "oldLines": 2, "newStart": 2, "newLines": 2,
                "lines": [" def add(a, b):", "-    return a - b", "+    return a + b"]}],
        });
        fill(&mut tool, "", false, &structured);
        assert_eq!(
            tool.kind,
            ToolKind::Edit {
                added: 1,
                removed: 1
            }
        );
        assert_eq!(
            tool.diff.as_deref(),
            Some(
                "--- /w/calc.py\n+++ /w/calc.py\n@@ -2,2 +2,2 @@\n def add(a, b):\n-    return a - b\n+    return a + b"
            ),
        );
    }

    #[test]
    fn a_new_file_is_every_line_added() {
        let mut tool = Tool::new(
            ToolKind::Edit {
                added: 2,
                removed: 0,
            },
            "a.txt",
        );
        let structured = json!({"type": "create", "filePath": "a.txt", "content": "one\ntwo", "structuredPatch": []});
        fill(&mut tool, "", false, &structured);
        assert_eq!(
            tool.diff.as_deref(),
            Some("--- a/a.txt\n+++ b/a.txt\n@@ -0,0 +1,2 @@\n+one\n+two")
        );
    }
}
