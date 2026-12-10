//! Reads git's unified diff into files, hunks and numbered lines.

use ferro_protocol::{DiffLine, FileChange, FileStatus, Hunk, LineKind};

/// Lines sent per file before the rest is cut, so one huge file can't stall the app.
const MAX_LINES_PER_FILE: usize = 3000;
const NO_FILE: &str = "/dev/null";

pub(crate) fn parse(diff: &str) -> Vec<FileChange> {
    let mut files = Vec::new();
    let mut file: Option<FileChange> = None;
    let mut old_line = 0;
    let mut new_line = 0;
    for line in diff.lines() {
        if let Some(header) = line.strip_prefix("diff --git ") {
            files.extend(file.take());
            file = Some(new_file(header));
            continue;
        }
        let Some(file) = file.as_mut() else { continue };
        if file.hunks.is_empty() && !line.starts_with("@@") {
            header_line(file, line);
            continue;
        }
        if let Some(range) = line.strip_prefix("@@ ") {
            let Some((old, new, section)) = hunk_header(range) else {
                continue;
            };
            (old_line, new_line) = (old, new);
            file.hunks.push(Hunk {
                section: section.to_owned(),
                lines: Vec::new(),
            });
            continue;
        }
        let (kind, text) = match line.split_at_checked(1) {
            Some(("+", text)) => (LineKind::Added, text),
            Some(("-", text)) => (LineKind::Removed, text),
            Some((" ", text)) => (LineKind::Context, text),
            // "\ No newline at end of file", or an empty context line some tools trim.
            _ if line.is_empty() => (LineKind::Context, ""),
            _ => continue,
        };
        let (old, new) = match kind {
            LineKind::Added => (None, Some(next(&mut new_line))),
            LineKind::Removed => (Some(next(&mut old_line)), None),
            LineKind::Context => (Some(next(&mut old_line)), Some(next(&mut new_line))),
        };
        match kind {
            LineKind::Added => file.added += 1,
            LineKind::Removed => file.removed += 1,
            LineKind::Context => {}
        }
        let sent: usize = file.hunks.iter().map(|hunk| hunk.lines.len()).sum();
        if sent >= MAX_LINES_PER_FILE {
            file.truncated = true;
            continue;
        }
        if let Some(hunk) = file.hunks.last_mut() {
            hunk.lines.push(DiffLine {
                kind,
                old,
                new,
                text: text.to_owned(),
            });
        }
    }
    files.extend(file);
    files
}

fn new_file(header: &str) -> FileChange {
    FileChange {
        path: same_path(header).unwrap_or_default(),
        old_path: None,
        status: FileStatus::Modified,
        added: 0,
        removed: 0,
        binary: false,
        truncated: false,
        hunks: Vec::new(),
    }
}

/// The path in `a/<path> b/<path>` when both sides name the same file, as they do unless it was
/// renamed. Splitting at the middle copes with spaces in the path.
fn same_path(header: &str) -> Option<String> {
    let half = header.len().checked_sub(1)? / 2;
    let old = header.get(..half)?.strip_prefix("a/")?;
    let new = header.get(half + 1..)?.strip_prefix("b/")?;
    (old == new).then(|| new.to_owned())
}

/// The lines between `diff --git` and the first hunk, which say what happened to the file.
fn header_line(file: &mut FileChange, line: &str) {
    if line.starts_with("new file mode") {
        file.status = FileStatus::Added;
    } else if line.starts_with("deleted file mode") {
        file.status = FileStatus::Deleted;
    } else if let Some(path) = line.strip_prefix("rename from ") {
        file.status = FileStatus::Renamed;
        file.old_path = Some(path.to_owned());
    } else if let Some(path) = line.strip_prefix("rename to ") {
        path.clone_into(&mut file.path);
    } else if let Some(path) = line.strip_prefix("--- ") {
        if path != NO_FILE && file.path.is_empty() {
            path.strip_prefix("a/")
                .unwrap_or(path)
                .clone_into(&mut file.path);
        }
    } else if let Some(path) = line.strip_prefix("+++ ") {
        if path != NO_FILE {
            path.strip_prefix("b/")
                .unwrap_or(path)
                .clone_into(&mut file.path);
        }
    } else if line.starts_with("Binary files ") {
        file.binary = true;
    }
}

/// `-12,5 +12,7 @@ fn section` into where the old and new sides start, and the section.
fn hunk_header(range: &str) -> Option<(u32, u32, &str)> {
    let (ranges, section) = range.split_once(" @@")?;
    let (old, new) = ranges.split_once(' ')?;
    let start = |side: &str, sign: char| -> Option<u32> {
        side.strip_prefix(sign)?.split(',').next()?.parse().ok()
    };
    Some((start(old, '-')?, start(new, '+')?, section.trim_start()))
}

fn next(line: &mut u32) -> u32 {
    let current = *line;
    *line += 1;
    current
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(kind: LineKind, old: Option<u32>, new: Option<u32>, text: &str) -> DiffLine {
        DiffLine {
            kind,
            old,
            new,
            text: text.into(),
        }
    }

    #[test]
    fn numbers_each_side_of_a_modified_file() {
        let diff = "\
diff --git a/src/calc.py b/src/calc.py
index 1111111..2222222 100644
--- a/src/calc.py
+++ b/src/calc.py
@@ -4,3 +4,4 @@ def add(a, b):
 def sub(a, b):
-    return a + b
+    return a - b
+
 # end
";
        let files = parse(diff);
        assert_eq!(files.len(), 1);
        let file = &files[0];
        assert_eq!(
            (file.path.as_str(), file.status, file.added, file.removed),
            ("src/calc.py", FileStatus::Modified, 2, 1)
        );
        assert_eq!(file.hunks[0].section, "def add(a, b):");
        assert_eq!(
            file.hunks[0].lines,
            [
                line(LineKind::Context, Some(4), Some(4), "def sub(a, b):"),
                line(LineKind::Removed, Some(5), None, "    return a + b"),
                line(LineKind::Added, None, Some(5), "    return a - b"),
                line(LineKind::Added, None, Some(6), ""),
                line(LineKind::Context, Some(6), Some(7), "# end"),
            ]
        );
    }

    #[test]
    fn tells_added_deleted_renamed_and_binary_files_apart() {
        let diff = "\
diff --git a/new file.txt b/new file.txt
new file mode 100644
index 0000000..3b18e51
--- /dev/null
+++ b/new file.txt
@@ -0,0 +1 @@
+hello
diff --git a/old.txt b/old.txt
deleted file mode 100644
index 3b18e51..0000000
--- a/old.txt
+++ /dev/null
@@ -1 +0,0 @@
-bye
\\ No newline at end of file
diff --git a/a.txt b/b.txt
similarity index 100%
rename from a.txt
rename to b.txt
diff --git a/logo.png b/logo.png
index 1111111..2222222 100644
Binary files a/logo.png and b/logo.png differ
";
        let files = parse(diff);
        let summary: Vec<_> = files
            .iter()
            .map(|file| {
                (
                    file.path.as_str(),
                    file.old_path.as_deref(),
                    file.status,
                    file.binary,
                    file.added,
                    file.removed,
                )
            })
            .collect();
        assert_eq!(
            summary,
            [
                ("new file.txt", None, FileStatus::Added, false, 1, 0),
                ("old.txt", None, FileStatus::Deleted, false, 0, 1),
                ("b.txt", Some("a.txt"), FileStatus::Renamed, false, 0, 0),
                ("logo.png", None, FileStatus::Modified, true, 0, 0),
            ]
        );
        assert_eq!(
            files[1].hunks[0].lines,
            [line(LineKind::Removed, Some(1), None, "bye")]
        );
    }

    #[test]
    fn a_long_file_is_cut_but_still_counted() {
        let added = "+line\n".repeat(3005);
        let diff = format!(
            "diff --git a/big.txt b/big.txt\nnew file mode 100644\n--- /dev/null\n+++ b/big.txt\n@@ -0,0 +1,3005 @@\n{added}"
        );
        let files = parse(&diff);
        assert!(files[0].truncated);
        assert_eq!(files[0].hunks[0].lines.len(), 3000);
        assert_eq!(files[0].added, 3005);
    }
}
