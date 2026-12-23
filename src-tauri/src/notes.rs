//! Notes live as plain Markdown files in one folder. Every path the UI sends
//! is relative to that folder and is validated so it can never escape it.

use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const TRASH: &str = ".trash";
/// Pasted pictures live here (`src/images.ts`), so they sync with the notes.
pub const IMAGES: &str = "images";
const NOTE_EXTS: [&str; 3] = ["md", "markdown", "txt"];
const MAX_HITS: usize = 200;

#[derive(Debug, Serialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub modified: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub children: Option<Vec<Entry>>,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct SearchHit {
    pub path: String,
    pub line: usize,
    pub snippet: String,
}

/// Resolve a UI-supplied relative path inside `root`, rejecting anything that
/// could point outside it (absolute paths, `..`, drive prefixes).
pub fn safe_join(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let rel = rel.trim_matches('/');
    if rel.is_empty() {
        return Err("empty path".into());
    }
    let mut out = root.to_path_buf();
    for c in Path::new(rel).components() {
        match c {
            Component::Normal(part) => out.push(part),
            _ => return Err(format!("invalid path: {rel}")),
        }
    }
    Ok(out)
}

fn rel_string(root: &Path, p: &Path) -> String {
    p.strip_prefix(root)
        .unwrap_or(p)
        .components()
        .map(|c| c.as_os_str().to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join("/")
}

fn modified_ms(p: &Path) -> u64 {
    fs::metadata(p)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn is_note(p: &Path) -> bool {
    p.extension()
        .and_then(|e| e.to_str())
        .map(|e| NOTE_EXTS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

pub fn data_url(mime: &str, bytes: &[u8]) -> String {
    format!("data:{mime};base64,{}", BASE64.encode(bytes))
}

pub fn image_mime(p: &Path) -> Option<&'static str> {
    let ext = p.extension()?.to_str()?.to_ascii_lowercase();
    Some(match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        _ => return None,
    })
}

/// The pictures folder, which the files screen leaves out: it would only look
/// like an empty folder there. One that also holds notes is still listed.
fn is_images_dir(p: &Path) -> bool {
    p.file_name()
        .is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case(IMAGES))
        && fs::read_dir(p).is_ok_and(|rd| rd.flatten().any(|f| image_mime(&f.path()).is_some()))
}

fn is_hidden(p: &Path) -> bool {
    p.file_name()
        .and_then(|n| n.to_str())
        .map(|n| n.starts_with('.'))
        .unwrap_or(false)
}

pub fn list_tree(root: &Path) -> Result<Vec<Entry>, String> {
    fs::create_dir_all(root).map_err(|e| e.to_string())?;
    walk(root, root)
}

fn walk(root: &Path, dir: &Path) -> Result<Vec<Entry>, String> {
    let mut out = Vec::new();
    let rd = fs::read_dir(dir).map_err(|e| e.to_string())?;
    for item in rd.flatten() {
        let p = item.path();
        if is_hidden(&p) {
            continue;
        }
        let name = item.file_name().to_string_lossy().into_owned();
        if p.is_dir() {
            let children = walk(root, &p)?;
            if dir == root && children.is_empty() && is_images_dir(&p) {
                continue;
            }
            out.push(Entry {
                name,
                path: rel_string(root, &p),
                is_dir: true,
                modified: modified_ms(&p),
                children: Some(children),
            });
        } else if is_note(&p) {
            out.push(Entry {
                name,
                path: rel_string(root, &p),
                is_dir: false,
                modified: modified_ms(&p),
                children: None,
            });
        }
    }
    out.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(out)
}

pub fn read_note(root: &Path, rel: &str) -> Result<String, String> {
    fs::read_to_string(safe_join(root, rel)?).map_err(|e| e.to_string())
}

/// Write via a temp file + rename so a crash never leaves a half-written note.
pub fn write_note(root: &Path, rel: &str, content: &str) -> Result<(), String> {
    write_atomic(&safe_join(root, rel)?, content.as_bytes())
}

/// A picture as a `data:` URL, which the webview can show as is.
pub fn read_image(root: &Path, rel: &str) -> Result<String, String> {
    let p = safe_join(root, rel)?;
    let mime = image_mime(&p).ok_or_else(|| format!("not a picture: {rel}"))?;
    let bytes = fs::read(p).map_err(|e| e.to_string())?;
    Ok(data_url(mime, &bytes))
}

/// Save a new picture. Never replaces an existing file.
pub fn write_image(root: &Path, rel: &str, data: &str) -> Result<(), String> {
    let target = safe_join(root, rel)?;
    if image_mime(&target).is_none() {
        return Err(format!("not a picture: {rel}"));
    }
    if target.exists() {
        return Err(format!("\"{rel}\" already exists"));
    }
    let bytes = BASE64.decode(data).map_err(|e| e.to_string())?;
    write_atomic(&target, &bytes)
}

fn write_atomic(target: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = target.parent().ok_or("no parent")?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let file_name = target.file_name().ok_or("no file name")?.to_string_lossy();
    let tmp = parent.join(format!(".{file_name}.typepad-tmp"));
    {
        let mut f = fs::File::create(&tmp).map_err(|e| e.to_string())?;
        f.write_all(bytes).map_err(|e| e.to_string())?;
        f.sync_all().map_err(|e| e.to_string())?;
    }
    fs::rename(&tmp, target).map_err(|e| e.to_string())
}

pub fn create_folder(root: &Path, rel: &str) -> Result<(), String> {
    fs::create_dir_all(safe_join(root, rel)?).map_err(|e| e.to_string())
}

pub fn rename_entry(root: &Path, from: &str, to: &str) -> Result<(), String> {
    let src = safe_join(root, from)?;
    let dst = safe_join(root, to)?;
    if src == dst {
        return Ok(());
    }
    // Allow case-only renames on case-insensitive filesystems.
    if dst.exists() && from.to_lowercase() != to.to_lowercase() {
        return Err(format!("\"{to}\" already exists"));
    }
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::rename(src, dst).map_err(|e| e.to_string())
}

/// Move into `<root>/.trash/` with a timestamp prefix. Nothing is deleted.
/// Moves an entry into `.trash/` and returns its new relative path (for Undo).
pub fn trash_entry(root: &Path, rel: &str) -> Result<String, String> {
    let src = safe_join(root, rel)?;
    let trash = root.join(TRASH);
    fs::create_dir_all(&trash).map_err(|e| e.to_string())?;
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let name = src.file_name().ok_or("no file name")?.to_string_lossy();
    let mut dst = trash.join(format!("{stamp} {name}"));
    let mut n = 2;
    while dst.exists() {
        dst = trash.join(format!("{stamp}-{n} {name}"));
        n += 1;
    }
    fs::rename(&src, &dst).map_err(|e| e.to_string())?;
    Ok(rel_string(root, &dst))
}

/// The first `max_chars` characters of each note (missing ones are skipped).
pub fn previews(root: &Path, paths: &[String], max_chars: usize) -> HashMap<String, String> {
    let mut out = HashMap::new();
    for rel in paths.iter().take(500) {
        let Ok(p) = safe_join(root, rel) else {
            continue;
        };
        let Ok(mut f) = fs::File::open(&p) else {
            continue;
        };
        let mut buf = vec![0u8; max_chars * 4];
        let n = f.read(&mut buf).unwrap_or(0);
        let text: String = String::from_utf8_lossy(&buf[..n])
            .chars()
            .take(max_chars)
            .collect();
        out.insert(rel.clone(), text);
    }
    out
}

pub fn search(root: &Path, query: &str) -> Result<Vec<SearchHit>, String> {
    let q = query.trim().to_lowercase();
    let mut hits = Vec::new();
    if q.is_empty() {
        return Ok(hits);
    }
    search_dir(root, root, &q, &mut hits);
    Ok(hits)
}

fn search_dir(root: &Path, dir: &Path, q: &str, hits: &mut Vec<SearchHit>) {
    let Ok(rd) = fs::read_dir(dir) else { return };
    for item in rd.flatten() {
        if hits.len() >= MAX_HITS {
            return;
        }
        let p = item.path();
        if is_hidden(&p) {
            continue;
        }
        if p.is_dir() {
            search_dir(root, &p, q, hits);
            continue;
        }
        if !is_note(&p) {
            continue;
        }
        let rel = rel_string(root, &p);
        let name = item.file_name().to_string_lossy().into_owned();
        if name.to_lowercase().contains(q) {
            hits.push(SearchHit {
                path: rel.clone(),
                line: 0,
                snippet: name,
            });
        }
        let Ok(text) = fs::read_to_string(&p) else {
            continue;
        };
        for (i, line) in text.lines().enumerate() {
            if hits.len() >= MAX_HITS {
                return;
            }
            if line.to_lowercase().contains(q) {
                hits.push(SearchHit {
                    path: rel.clone(),
                    line: i + 1,
                    snippet: line.trim().chars().take(160).collect(),
                });
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn root() -> tempfile::TempDir {
        tempfile::tempdir().unwrap()
    }

    #[test]
    fn rejects_escaping_paths() {
        let r = root();
        assert!(safe_join(r.path(), "../etc/passwd").is_err());
        assert!(safe_join(r.path(), "/etc/passwd").is_ok_and(|p| p.starts_with(r.path())));
        assert!(safe_join(r.path(), "a/../../b").is_err());
        assert!(safe_join(r.path(), "").is_err());
        assert!(safe_join(r.path(), "a/b.md").is_ok());
    }

    #[test]
    fn write_read_list_roundtrip() {
        let r = root();
        write_note(r.path(), "Ideas/one.md", "# One").unwrap();
        write_note(r.path(), "b.md", "bee").unwrap();
        fs::write(r.path().join("image.png"), "x").unwrap();
        assert_eq!(read_note(r.path(), "Ideas/one.md").unwrap(), "# One");
        let tree = list_tree(r.path()).unwrap();
        assert_eq!(tree.len(), 2, "png is skipped: {tree:?}");
        assert!(tree[0].is_dir, "folders first");
        assert_eq!(tree[0].children.as_ref().unwrap()[0].path, "Ideas/one.md");
        // No temp files left behind.
        assert!(!r.path().join("Ideas/.one.md.typepad-tmp").exists());
    }

    #[test]
    fn pictures_roundtrip_and_stay_off_the_files_screen() {
        let r = root();
        write_image(r.path(), "images/a.png", "iVBORw==").unwrap();
        assert_eq!(
            fs::read(r.path().join("images/a.png")).unwrap(),
            [0x89, b'P', b'N', b'G']
        );
        assert_eq!(
            read_image(r.path(), "images/a.png").unwrap(),
            "data:image/png;base64,iVBORw=="
        );
        assert!(list_tree(r.path()).unwrap().is_empty());
        // Never overwrites, never leaves the folder, never touches notes.
        assert!(write_image(r.path(), "images/a.png", "AAAA").is_err());
        assert!(write_image(r.path(), "../a.png", "AAAA").is_err());
        assert!(write_image(r.path(), "a.md", "AAAA").is_err());
        assert!(write_image(r.path(), "images/b.png", "not base64!").is_err());
        assert!(read_image(r.path(), "../a.png").is_err());
        // A folder of that name with notes in it is Austin's own: keep it visible.
        write_note(r.path(), "images/list.md", "x").unwrap();
        assert_eq!(list_tree(r.path()).unwrap().len(), 1);
    }

    #[test]
    fn an_empty_folder_named_images_is_listed() {
        let r = root();
        create_folder(r.path(), "images").unwrap();
        assert_eq!(list_tree(r.path()).unwrap().len(), 1);
    }

    #[test]
    fn rename_refuses_overwrite() {
        let r = root();
        write_note(r.path(), "a.md", "a").unwrap();
        write_note(r.path(), "b.md", "b").unwrap();
        assert!(rename_entry(r.path(), "a.md", "b.md").is_err());
        rename_entry(r.path(), "a.md", "sub/c.md").unwrap();
        assert_eq!(read_note(r.path(), "sub/c.md").unwrap(), "a");
    }

    #[test]
    fn trash_keeps_files_and_hides_them() {
        let r = root();
        write_note(r.path(), "gone.md", "x").unwrap();
        let moved = trash_entry(r.path(), "gone.md").unwrap();
        assert!(list_tree(r.path()).unwrap().is_empty());
        assert!(moved.starts_with(".trash/") && moved.ends_with(" gone.md"));
        let trashed: Vec<_> = fs::read_dir(r.path().join(TRASH)).unwrap().collect();
        assert_eq!(trashed.len(), 1);
        // Undo puts it back.
        rename_entry(r.path(), &moved, "gone.md").unwrap();
        assert_eq!(read_note(r.path(), "gone.md").unwrap(), "x");
    }

    #[test]
    fn previews_are_short_and_skip_bad_paths() {
        let r = root();
        write_note(r.path(), "a.md", &"é".repeat(1000)).unwrap();
        let got = previews(
            r.path(),
            &["a.md".into(), "../x".into(), "missing.md".into()],
            300,
        );
        assert_eq!(got.len(), 1);
        assert_eq!(got["a.md"].chars().count(), 300);
    }

    #[test]
    fn search_finds_names_and_lines() {
        let r = root();
        write_note(r.path(), "Groceries.md", "milk\neggs\nOat Milk").unwrap();
        write_note(r.path(), ".trash/old.md", "milk").unwrap();
        let hits = search(r.path(), "milk").unwrap();
        assert_eq!(hits.len(), 2);
        assert_eq!(hits[1].line, 3);
        assert_eq!(search(r.path(), "grocer").unwrap()[0].line, 0);
    }
}
