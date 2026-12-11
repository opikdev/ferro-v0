//! Reads git's unified diff into one patch per file, with what the patch says about the file.

use std::fmt::Write as _;

use ferro_protocol::{FileChange, FileStatus};

/// Lines sent per file before the rest is cut, so one huge file can't stall the app.
const MAX_LINES_PER_FILE: usize = 3000;
const NO_FILE: &str = "/dev/null";
const HUNK_START: &str = "@@ ";

pub(crate) fn parse(diff: &str) -> Vec<FileChange> {
    let mut files = Vec::new();
    let mut file: Option<Reading> = None;
    for line in diff.lines() {
        if let Some(header) = line.strip_prefix("diff --git ") {
            files.extend(file.take().map(Reading::finish));
            file = Some(Reading::new(header, line));
            continue;
        }
        if let Some(file) = file.as_mut() {
            file.line(line);
        }
    }
    files.extend(file.map(Reading::finish));
    files
}

/// The patch for hunk `index` of a one-file patch alone: its file header and that hunk, as
/// `git apply` takes it.
pub(crate) fn hunk_patch(patch: &str, index: usize) -> Option<String> {
    let mut header = String::new();
    let mut hunks: Vec<String> = Vec::new();
    for line in patch.lines() {
        if line.starts_with(HUNK_START) {
            hunks.push(String::new());
        }
        let into = hunks.last_mut().unwrap_or(&mut header);
        push_line(into, line);
    }
    let hunk = hunks.get(index)?;
    Some(header + hunk)
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Context,
    Added,
    Removed,
}

/// A file's diff as it is read: the header so far, and the hunk being read.
struct Reading {
    file: FileChange,
    hunk: Option<Hunk>,
    /// Lines put in the patch so far, which stops at `MAX_LINES_PER_FILE`.
    sent: usize,
}

/// A hunk's lines, kept until it ends so its header counts only the lines that were sent.
struct Hunk {
    old_start: u32,
    new_start: u32,
    section: String,
    old_count: u32,
    new_count: u32,
    body: String,
}

impl Reading {
    fn new(header: &str, line: &str) -> Self {
        let mut patch = String::new();
        push_line(&mut patch, line);
        Self {
            file: FileChange {
                path: same_path(header).unwrap_or_default(),
                old_path: None,
                status: FileStatus::Modified,
                added: 0,
                removed: 0,
                binary: false,
                truncated: false,
                similarity: None,
                old_mode: None,
                new_mode: None,
                patch,
            },
            hunk: None,
            sent: 0,
        }
    }

    fn line(&mut self, line: &str) {
        if let Some(range) = line.strip_prefix(HUNK_START) {
            self.end_hunk();
            self.hunk = hunk_header(range).map(|(old_start, new_start, section)| Hunk {
                old_start,
                new_start,
                section: section.to_owned(),
                old_count: 0,
                new_count: 0,
                body: String::new(),
            });
            return;
        }
        let Some(hunk) = self.hunk.as_mut() else {
            header_line(&mut self.file, line);
            push_line(&mut self.file.patch, line);
            return;
        };
        let kind = match line.as_bytes().first() {
            Some(b'+') => Kind::Added,
            Some(b'-') => Kind::Removed,
            // "\ No newline at end of file" belongs to the line before it.
            Some(b'\\') => {
                if self.sent < MAX_LINES_PER_FILE {
                    push_line(&mut hunk.body, line);
                }
                return;
            }
            // A context line, or an empty one some tools trim the space from.
            _ => Kind::Context,
        };
        match kind {
            Kind::Added => self.file.added += 1,
            Kind::Removed => self.file.removed += 1,
            Kind::Context => {}
        }
        if self.sent >= MAX_LINES_PER_FILE {
            self.file.truncated = true;
            return;
        }
        self.sent += 1;
        if kind != Kind::Added {
            hunk.old_count += 1;
        }
        if kind != Kind::Removed {
            hunk.new_count += 1;
        }
        push_line(&mut hunk.body, if line.is_empty() { " " } else { line });
    }

    fn end_hunk(&mut self) {
        let Some(hunk) = self.hunk.take() else { return };
        if hunk.old_count + hunk.new_count == 0 {
            return;
        }
        let section = if hunk.section.is_empty() {
            String::new()
        } else {
            format!(" {}", hunk.section)
        };
        let _ = writeln!(
            self.file.patch,
            "@@ -{},{} +{},{} @@{section}",
            hunk.old_start, hunk.old_count, hunk.new_start, hunk.new_count,
        );
        self.file.patch.push_str(&hunk.body);
    }

    fn finish(mut self) -> FileChange {
        self.end_hunk();
        self.file
    }
}

fn push_line(into: &mut String, line: &str) {
    into.push_str(line);
    into.push('\n');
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
    if let Some(mode) = line.strip_prefix("new file mode ") {
        file.status = FileStatus::Added;
        file.new_mode = Some(mode.to_owned());
    } else if let Some(mode) = line.strip_prefix("deleted file mode ") {
        file.status = FileStatus::Deleted;
        file.old_mode = Some(mode.to_owned());
    } else if let Some(mode) = line.strip_prefix("old mode ") {
        file.old_mode = Some(mode.to_owned());
    } else if let Some(mode) = line.strip_prefix("new mode ") {
        file.new_mode = Some(mode.to_owned());
    } else if let Some(percent) = line.strip_prefix("similarity index ") {
        file.similarity = percent.trim_end_matches('%').parse().ok();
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

#[cfg(test)]
mod tests {
    use super::*;

    const MODIFIED: &str = "\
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
@@ -20,2 +21,2 @@ def mul(a, b):
-    return a / b
+    return a * b
 # tail
";

    #[test]
    fn keeps_each_files_patch_and_counts_its_lines() {
        let files = parse(MODIFIED);
        assert_eq!(files.len(), 1);
        let file = &files[0];
        assert_eq!(
            (file.path.as_str(), file.status, file.added, file.removed),
            ("src/calc.py", FileStatus::Modified, 3, 2)
        );
        assert!(!file.truncated);
        assert_eq!(file.patch, MODIFIED);
    }

    #[test]
    fn tells_added_deleted_renamed_binary_and_mode_changes_apart() {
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
similarity index 94%
rename from a.txt
rename to b.txt
diff --git a/logo.png b/logo.png
index 1111111..2222222 100644
Binary files a/logo.png and b/logo.png differ
diff --git a/run.sh b/run.sh
old mode 100644
new mode 100755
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
                ("run.sh", None, FileStatus::Modified, false, 0, 0),
            ]
        );
        assert_eq!(files[0].new_mode.as_deref(), Some("100644"));
        assert_eq!(files[2].similarity, Some(94));
        assert_eq!(
            (files[4].old_mode.as_deref(), files[4].new_mode.as_deref()),
            (Some("100644"), Some("100755"))
        );
        assert!(
            files[1]
                .patch
                .ends_with("@@ -1,1 +0,0 @@\n-bye\n\\ No newline at end of file\n")
        );
    }

    #[test]
    fn a_long_file_is_cut_to_a_patch_that_still_applies() {
        let added = "+line\n".repeat(3005);
        let diff = format!(
            "diff --git a/big.txt b/big.txt\nnew file mode 100644\n--- /dev/null\n+++ b/big.txt\n@@ -0,0 +1,3005 @@\n{added}"
        );
        let files = parse(&diff);
        assert!(files[0].truncated);
        assert_eq!(files[0].added, 3005);
        assert!(files[0].patch.contains("@@ -0,0 +1,3000 @@\n"));
        assert_eq!(files[0].patch.matches("+line\n").count(), 3000);
    }

    #[test]
    fn picks_one_hunk_with_its_file_header() {
        let second = hunk_patch(MODIFIED, 1).expect("a second hunk");
        assert_eq!(
            second,
            "\
diff --git a/src/calc.py b/src/calc.py
index 1111111..2222222 100644
--- a/src/calc.py
+++ b/src/calc.py
@@ -20,2 +21,2 @@ def mul(a, b):
-    return a / b
+    return a * b
 # tail
"
        );
        assert_eq!(hunk_patch(MODIFIED, 2), None);
    }
}
