//! Per-note version history, read from the git repo that sync keeps in the
//! notes folder. Read-only: restoring happens in the editor, so it's undoable.

use crate::notes::safe_join;
use crate::sync::{is_repo, local};
use serde::Serialize;
use std::path::Path;

const MAX_VERSIONS: &str = "-n200";

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct Version {
    pub id: String,
    /// Unix ms.
    pub time: u64,
    pub label: String,
    /// The note's path in that commit (follows renames).
    pub path: String,
}

/// Versions of `rel`, newest first. Empty when the folder isn't a git repo yet.
pub fn history(root: &Path, rel: &str) -> Result<Vec<Version>, String> {
    safe_join(root, rel)?;
    if !is_repo(root) {
        return Ok(vec![]);
    }
    // One record per commit: \x1e id \x1f unix-seconds \x1f subject, then the
    // file's path in that commit on its own line (--name-only + --follow).
    let out = local(
        root,
        &[
            "log",
            "--follow",
            MAX_VERSIONS,
            "--name-only",
            "--format=%x1e%H%x1f%ct%x1f%s",
            "--",
            rel,
        ],
    );
    let Ok(out) = out else {
        return Ok(vec![]); // e.g. a repo with no commits yet
    };
    Ok(parse_log(&out.text(), rel))
}

fn parse_log(text: &str, fallback: &str) -> Vec<Version> {
    text.split('\u{1e}')
        .filter_map(|rec| {
            let mut lines = rec.lines().filter(|l| !l.trim().is_empty());
            let head = lines.next()?;
            let mut parts = head.split('\u{1f}');
            let id = parts.next()?.trim().to_string();
            let secs: u64 = parts.next()?.trim().parse().ok()?;
            let label = parts.next().unwrap_or("").trim().to_string();
            let path = lines.next().unwrap_or(fallback).trim().to_string();
            Some(Version {
                id,
                time: secs * 1000,
                label,
                path,
            })
        })
        .collect()
}

/// The text of `rel` as it was in commit `id`.
pub fn version_text(root: &Path, id: &str, rel: &str) -> Result<String, String> {
    safe_join(root, rel)?;
    if id.len() < 7 || !id.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("invalid version id".into());
    }
    let spec = format!("{id}:{rel}");
    let out = local(root, &["show", &spec])?;
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::notes::{rename_entry, write_note};
    use crate::sync;
    use std::sync::Mutex;

    #[test]
    fn follows_a_note_through_edits_and_renames() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("notes");
        sync::setup(&root, "").unwrap(); // local history only
        let lock = Mutex::new(());
        let body = "# Plan\n\n- buy milk\n- call the bank\n- book flights\n";
        let v1 = format!("{body}- v1\n");
        let v2 = format!("{body}- v2\n");
        let v3 = format!("{body}- v3\n");
        write_note(&root, "Plan.md", &v1).unwrap();
        sync::sync(&root, &lock).unwrap();
        write_note(&root, "Plan.md", &v2).unwrap();
        sync::sync(&root, &lock).unwrap();
        // Git follows a rename by content similarity: a renamed note with a
        // small edit keeps its history.
        rename_entry(&root, "Plan.md", "Work/Plan.md").unwrap();
        write_note(&root, "Work/Plan.md", &v3).unwrap();
        sync::sync(&root, &lock).unwrap();

        let versions = history(&root, "Work/Plan.md").unwrap();
        assert_eq!(versions.len(), 3, "{versions:?}");
        assert_eq!(versions[2].path, "Plan.md");
        let oldest = version_text(&root, &versions[2].id, &versions[2].path).unwrap();
        assert_eq!(oldest, v1);
        let newest = version_text(&root, &versions[0].id, &versions[0].path).unwrap();
        assert_eq!(newest, v3);
    }

    #[test]
    fn empty_without_git_and_rejects_bad_input() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(history(tmp.path(), "a.md").unwrap().is_empty());
        assert!(history(tmp.path(), "../a.md").is_err());
        assert!(version_text(tmp.path(), "--output=x", "a.md").is_err());
    }
}
