//! Git-backed sync for the notes folder.
//!
//! Uses the system `git` CLI so Austin's own SSH keys and credential helpers
//! just work. One sync = commit everything, fetch, rebase onto the remote,
//! push. When both devices changed the same file, nothing is lost: this
//! device's text stays in the note and the other device's text is saved next
//! to it as "Name (conflict <date>).md".

use serde::Serialize;
use std::collections::HashSet;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

/// Local git commands never hang (git fails fast on locks), so this only has
/// to stop a truly stuck process. It must be long: killing `git rebase`
/// halfway leaves the folder showing only part of the notes. A 30 second
/// limit did exactly that to a big first sync on Windows (2026-12-16).
const LOCAL_TIMEOUT: Duration = Duration::from_secs(600);
/// Refuse to commit, pull in or push a change that removes at least this
/// many notes *and* more than half of them. Nothing in TypePad deletes
/// notes (trash is a move), so that only happens when something went wrong.
const MASS_DELETE_MIN: usize = 5;
const NET_TIMEOUT: Duration = Duration::from_secs(90);
const PUSH_ATTEMPTS: usize = 3;
const GITIGNORE: &str = "# TypePad temp files\n.*.typepad-tmp\n";

#[derive(Serialize, Debug, Clone, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct SyncInfo {
    pub git_installed: bool,
    pub repo: bool,
    pub remote: String,
    pub branch: String,
}

#[derive(Serialize, Debug, Clone, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct SyncResult {
    /// Local edits were committed.
    pub committed: bool,
    /// Notes changed on disk because of the other device (reload them).
    pub changed: Vec<String>,
    /// Conflict copies created, relative paths.
    pub conflicts: Vec<String>,
    pub pushed: bool,
}

pub(crate) struct Out {
    pub(crate) ok: bool,
    pub(crate) stdout: Vec<u8>,
    stderr: String,
}

impl Out {
    pub(crate) fn text(&self) -> String {
        String::from_utf8_lossy(&self.stdout).trim().to_string()
    }
}

fn git_cmd(root: &Path, args: &[&str]) -> Command {
    let mut c = Command::new("git");
    no_console(&mut c);
    c.current_dir(root)
        .args([
            "-c",
            "core.quotepath=false",
            "-c",
            "commit.gpgsign=false",
            "-c",
            "core.autocrlf=false",
            "-c",
            "rebase.autoStash=false",
            "-c",
            "core.editor=true",
        ])
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_EDITOR", "true")
        .env("LC_ALL", "C")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    // Never let git discover a repository *above* the notes folder.
    if let Some(parent) = root.parent() {
        c.env("GIT_CEILING_DIRECTORIES", parent);
    }
    c
}

/// On Windows a GUI app that runs git gets a console window flashing up for
/// every command (a dozen per sync). CREATE_NO_WINDOW stops that.
fn no_console(c: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        c.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    let _ = c;
}

/// Run git with a timeout so a hung network call can never freeze sync.
fn run(root: &Path, args: &[&str], timeout: Duration) -> Result<Out, String> {
    let mut child = git_cmd(root, args)
        .spawn()
        .map_err(|e| format!("Couldn't run git ({e}). {}", install_git_hint()))?;
    let mut so = child.stdout.take().unwrap();
    let mut se = child.stderr.take().unwrap();
    let t1 = thread::spawn(move || {
        let mut b = Vec::new();
        let _ = so.read_to_end(&mut b);
        b
    });
    let t2 = thread::spawn(move || {
        let mut s = String::new();
        let _ = se.read_to_string(&mut s);
        s
    });
    let deadline = Instant::now() + timeout;
    let status = loop {
        match child.try_wait().map_err(|e| e.to_string())? {
            Some(st) => break st,
            None if Instant::now() > deadline => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("git {} timed out", args.first().unwrap_or(&"")));
            }
            None => thread::sleep(Duration::from_millis(20)),
        }
    };
    Ok(Out {
        ok: status.success(),
        stdout: t1.join().unwrap_or_default(),
        stderr: t2.join().unwrap_or_default(),
    })
}

/// Run git and fail with a readable message unless it succeeds.
fn check(root: &Path, args: &[&str], timeout: Duration) -> Result<Out, String> {
    let out = run(root, args, timeout)?;
    if out.ok {
        Ok(out)
    } else {
        Err(friendly(&out.stderr))
    }
}

pub(crate) fn local(root: &Path, args: &[&str]) -> Result<Out, String> {
    check(root, args, LOCAL_TIMEOUT)
}

/// Turn git's stderr into something Austin can act on.
pub fn friendly(stderr: &str) -> String {
    let s = stderr.to_lowercase();
    if s.contains("could not resolve host")
        || s.contains("network is unreachable")
        || s.contains("connection timed out")
        || s.contains("temporary failure in name resolution")
        || s.contains("connection refused")
    {
        return "Offline: couldn't reach the sync remote".into();
    }
    if s.contains("permission denied (publickey")
        || s.contains("authentication failed")
        || s.contains("could not read username")
        || s.contains("could not read password")
        || s.contains("terminal prompts disabled")
        || s.contains("host key verification failed")
    {
        return "Git couldn't sign in to the remote. Set up an SSH key or `gh auth setup-git` (see Sync help)".into();
    }
    if s.contains("repository not found") || s.contains("does not appear to be a git repository") {
        return "The sync remote wasn't found. Check the URL in Settings".into();
    }
    let line = stderr
        .lines()
        .map(str::trim)
        .find(|l| l.starts_with("fatal:") || l.starts_with("error:"))
        .or_else(|| stderr.lines().map(str::trim).find(|l| !l.is_empty()))
        .unwrap_or("git failed");
    line.to_string()
}

pub fn git_installed() -> bool {
    let mut c = Command::new("git");
    no_console(&mut c);
    c.arg("--version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

pub(crate) fn is_repo(root: &Path) -> bool {
    root.join(".git").exists()
}

fn branch(root: &Path) -> String {
    run(
        root,
        &["symbolic-ref", "--short", "-q", "HEAD"],
        LOCAL_TIMEOUT,
    )
    .ok()
    .filter(|o| o.ok)
    .map(|o| o.text())
    .filter(|b| !b.is_empty())
    .unwrap_or_else(|| "main".into())
}

fn remote_url(root: &Path) -> String {
    run(root, &["remote", "get-url", "origin"], LOCAL_TIMEOUT)
        .ok()
        .filter(|o| o.ok)
        .map(|o| o.text())
        .unwrap_or_default()
}

pub fn info(root: &Path) -> SyncInfo {
    let installed = git_installed();
    let repo = installed && is_repo(root);
    SyncInfo {
        git_installed: installed,
        repo,
        remote: if repo {
            remote_url(root)
        } else {
            String::new()
        },
        branch: if repo { branch(root) } else { String::new() },
    }
}

pub fn hostname() -> String {
    fs::read_to_string("/etc/hostname")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(|| std::env::var("HOSTNAME").ok())
        .or_else(|| std::env::var("COMPUTERNAME").ok()) // Windows
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "this device".into())
}

/// How to install git on this OS, for error messages.
pub fn install_git_hint() -> &'static str {
    if cfg!(windows) {
        "Install Git for Windows from https://git-scm.com/download/win, then restart TypePad"
    } else {
        "Install it with: sudo apt install git"
    }
}

/// Turn the notes folder into a git repo (if needed) and point it at `url`.
/// An empty URL keeps local history only.
pub fn setup(root: &Path, url: &str) -> Result<SyncInfo, String> {
    let url = url.trim();
    if url.starts_with('-') || url.contains(char::is_whitespace) {
        return Err("That doesn't look like a git URL".into());
    }
    if !git_installed() {
        return Err(format!("Git isn't installed. {}", install_git_hint()));
    }
    fs::create_dir_all(root).map_err(|e| e.to_string())?;
    if !is_repo(root) {
        if run(root, &["init", "-q", "-b", "main"], LOCAL_TIMEOUT)?.ok {
        } else {
            local(root, &["init", "-q"])?;
            local(root, &["symbolic-ref", "HEAD", "refs/heads/main"])?;
        }
    }
    let ignore = root.join(".gitignore");
    if !ignore.exists() {
        fs::write(&ignore, GITIGNORE).map_err(|e| e.to_string())?;
    }
    ensure_identity(root)?;
    let has_origin = run(root, &["remote", "get-url", "origin"], LOCAL_TIMEOUT)?.ok;
    match (url.is_empty(), has_origin) {
        (true, true) => drop(local(root, &["remote", "remove", "origin"])?),
        (true, false) => {}
        (false, true) => drop(local(root, &["remote", "set-url", "origin", url])?),
        (false, false) => drop(local(root, &["remote", "add", "origin", url])?),
    }
    Ok(info(root))
}

fn ensure_identity(root: &Path) -> Result<(), String> {
    let email = run(root, &["config", "user.email"], LOCAL_TIMEOUT)?;
    if !email.ok || email.text().is_empty() {
        let host = hostname();
        local(root, &["config", "user.name", &format!("TypePad ({host})")])?;
        local(root, &["config", "user.email", "typepad@localhost"])?;
    }
    Ok(())
}

/// A previous sync was interrupted (app killed, git killed): abort the
/// half-done rebase, which restores the exact pre-sync files. Never commit
/// on top of a half-done rebase: that would record missing notes as deleted.
fn recover_interrupted(root: &Path) -> Result<(), String> {
    let lock = root.join(".git").join("index.lock");
    if lock.exists() {
        // Left behind by a killed git. Only TypePad runs git here, and only
        // one sync at a time, so an old lock is stale.
        let old = fs::metadata(&lock)
            .and_then(|m| m.modified())
            .map(|t| t.elapsed().unwrap_or_default() > Duration::from_secs(30))
            .unwrap_or(true);
        if old || rebase_in_progress(root) {
            let _ = fs::remove_file(&lock);
        }
    }
    if rebase_in_progress(root) {
        let _ = run(root, &["rebase", "--abort"], LOCAL_TIMEOUT);
        if rebase_in_progress(root) {
            return Err(
                "Sync stopped safely: a previous sync was interrupted and couldn't be undone. \
                        Your notes are in the folder's history; ask for help restoring them"
                    .into(),
            );
        }
    }
    Ok(())
}

fn rebase_in_progress(root: &Path) -> bool {
    let g = root.join(".git");
    g.join("rebase-merge").exists() || g.join("rebase-apply").exists()
}

fn rev(root: &Path, r: &str) -> Option<String> {
    run(root, &["rev-parse", "--verify", "-q", r], LOCAL_TIMEOUT)
        .ok()
        .filter(|o| o.ok)
        .map(|o| o.text())
}

fn z_list(out: &Out) -> Vec<String> {
    out.stdout
        .split(|b| *b == 0)
        .filter(|s| !s.is_empty())
        .map(|s| String::from_utf8_lossy(s).into_owned())
        .collect()
}

fn count_files(root: &Path, tree: &str) -> Result<usize, String> {
    Ok(z_list(&local(root, &["ls-tree", "-r", "-z", "--name-only", tree])?).len())
}

/// How many files `to` deletes compared with `from`, if that is a mass
/// deletion (see MASS_DELETE_MIN). `to` = None compares with the index.
fn mass_deletion(root: &Path, from: &str, to: Option<&str>) -> Result<Option<usize>, String> {
    let total = count_files(root, from)?;
    let mut args = vec![
        "diff",
        "--name-only",
        "-z",
        "--no-renames",
        "--diff-filter=D",
    ];
    match to {
        Some(t) => args.extend([from, t]),
        None => args.extend(["--cached", from]),
    }
    args.push("--");
    let deleted = z_list(&local(root, &args)?).len();
    Ok((deleted >= MASS_DELETE_MIN && deleted * 2 > total).then_some(deleted))
}

fn mass_delete_error(n: usize, what: &str) -> String {
    format!(
        "Sync paused to protect your notes: {what} would remove {n} notes. Nothing was changed. \
         Your notes are safe in the folder's history; ask for help restoring them"
    )
}

/// Commit everything in the folder. Returns true if there was anything to commit.
fn commit_all(root: &Path) -> Result<bool, String> {
    local(root, &["add", "-A"])?;
    let status = local(root, &["status", "--porcelain", "-z"])?;
    if status.stdout.is_empty() {
        return Ok(false);
    }
    if rev(root, "HEAD").is_some() {
        if let Some(n) = mass_deletion(root, "HEAD", None)? {
            let _ = run(root, &["reset", "-q"], LOCAL_TIMEOUT);
            return Err(mass_delete_error(n, "this computer's notes folder"));
        }
    }
    let msg = format!("TypePad sync from {}", hostname());
    local(root, &["commit", "-q", "--no-verify", "-m", &msg])?;
    Ok(true)
}

/// One full sync. `fs_lock` is held while git rewrites files on disk, so the
/// app can't save a note in the middle of a rebase.
pub fn sync(root: &Path, fs_lock: &Mutex<()>) -> Result<SyncResult, String> {
    if !git_installed() {
        return Err(format!("Git isn't installed. {}", install_git_hint()));
    }
    if !is_repo(root) {
        return Err("Sync isn't set up yet. Open Settings to set it up".into());
    }
    let mut result = SyncResult::default();
    {
        let _g = fs_lock.lock().unwrap_or_else(|e| e.into_inner());
        recover_interrupted(root)?;
        ensure_identity(root)?;
        result.committed = commit_all(root)?;
    }
    if remote_url(root).is_empty() {
        return Ok(result);
    }
    let br = branch(root);
    let remote_ref = format!("refs/remotes/origin/{br}");
    let mut changed: HashSet<String> = HashSet::new();
    for attempt in 0..PUSH_ATTEMPTS {
        check(root, &["fetch", "-q", "origin"], NET_TIMEOUT)?;
        if rev(root, &remote_ref).is_some() {
            let _g = fs_lock.lock().unwrap_or_else(|e| e.into_inner());
            let before = rev(root, "HEAD");
            match &before {
                // Brand new folder with nothing committed: just take the remote.
                None => drop(local(root, &["checkout", "-q", "-B", &br, &remote_ref])?),
                Some(_) => result.conflicts.extend(rebase_onto(root, &remote_ref)?),
            }
            let after = rev(root, "HEAD");
            if let (Some(b), Some(_)) = (&before, &after) {
                if let Some(n) = mass_deletion(root, b, Some("HEAD"))? {
                    // Put this computer back exactly as it was.
                    local(root, &["reset", "-q", "--hard", b])?;
                    return Err(mass_delete_error(n, "the other computer's changes"));
                }
            }
            if before != after {
                let range_from = before.unwrap_or_else(|| empty_tree(root));
                let diff = local(
                    root,
                    &["diff", "--name-only", "-z", &range_from, "HEAD", "--"],
                )?;
                changed.extend(z_list(&diff));
            }
            let ahead = local(
                root,
                &["rev-list", "--count", &format!("{remote_ref}..HEAD")],
            )?;
            if ahead.text() == "0" {
                break;
            }
        } else if rev(root, "HEAD").is_none() {
            break; // nothing anywhere yet
        }
        if rev(root, &remote_ref).is_some() {
            if let Some(n) = mass_deletion(root, &remote_ref, Some("HEAD"))? {
                return Err(mass_delete_error(n, "sending this computer's changes"));
            }
        }
        let push = run(
            root,
            &[
                "push",
                "-q",
                "-u",
                "origin",
                &format!("HEAD:refs/heads/{br}"),
            ],
            NET_TIMEOUT,
        )?;
        if push.ok {
            result.pushed = true;
            break;
        }
        let rejected = push.stderr.contains("[rejected]")
            || push.stderr.contains("fetch first")
            || push.stderr.contains("non-fast-forward");
        if !rejected || attempt + 1 == PUSH_ATTEMPTS {
            return Err(friendly(&push.stderr));
        }
        // Someone pushed in between: fetch, rebase and try again.
    }
    let mut changed: Vec<String> = changed.into_iter().collect();
    changed.sort();
    result.changed = changed;
    Ok(result)
}

fn empty_tree(root: &Path) -> String {
    // stdin is null, so this hashes an empty tree on every OS (no /dev/null,
    // which Windows doesn't have).
    run(
        root,
        &["hash-object", "-t", "tree", "--stdin"],
        LOCAL_TIMEOUT,
    )
    .ok()
    .filter(|o| o.ok && !o.text().is_empty())
    .map(|o| o.text())
    .unwrap_or_else(|| "4b825dc642cb6eb9a060e54bf8d69288fbee4904".into())
}

/// Rebase local commits onto `upstream`, resolving every conflict by keeping
/// both versions. Returns the conflict copies it created.
fn rebase_onto(root: &Path, upstream: &str) -> Result<Vec<String>, String> {
    let mut copies = Vec::new();
    let first = run(root, &["rebase", "-q", upstream], LOCAL_TIMEOUT)?;
    if first.ok && !rebase_in_progress(root) {
        return Ok(copies);
    }
    let stamp = stamp();
    for _ in 0..500 {
        if !rebase_in_progress(root) {
            return Ok(copies);
        }
        let unmerged = z_list(&local(
            root,
            &["diff", "--name-only", "-z", "--diff-filter=U"],
        )?);
        for path in &unmerged {
            if let Some(copy) = keep_both(root, path, &stamp)? {
                copies.push(copy);
            }
        }
        local(root, &["add", "-A"])?;
        let cont = run(root, &["rebase", "--continue"], LOCAL_TIMEOUT)?;
        if cont.ok || !rebase_in_progress(root) {
            continue;
        }
        let staged = run(root, &["diff", "--cached", "--quiet"], LOCAL_TIMEOUT)?;
        let unmerged_left = !local(root, &["diff", "--name-only", "--diff-filter=U"])?
            .stdout
            .is_empty();
        if staged.ok && !unmerged_left {
            // Resolution left this commit empty (both sides already equal).
            local(root, &["rebase", "--skip"])?;
        } else if !unmerged_left {
            let _ = run(root, &["rebase", "--abort"], LOCAL_TIMEOUT);
            return Err(format!("Sync stopped safely: {}", friendly(&cont.stderr)));
        }
    }
    let _ = run(root, &["rebase", "--abort"], LOCAL_TIMEOUT);
    Err("Sync stopped safely: too many conflicts".into())
}

/// Resolve one conflicted path without losing either side. During a rebase,
/// stage 2 is the remote ("ours") and stage 3 is this device's commit.
fn keep_both(root: &Path, path: &str, stamp: &str) -> Result<Option<String>, String> {
    let ls = local(root, &["ls-files", "-u", "-z", "--", path])?;
    let (mut remote, mut mine) = (None, None);
    for rec in z_list(&ls) {
        // "<mode> <sha> <stage>\t<path>"
        let meta = rec.split('\t').next().unwrap_or("");
        let parts: Vec<&str> = meta.split(' ').collect();
        if parts.len() == 3 {
            match parts[2] {
                "2" => remote = Some(parts[1].to_string()),
                "3" => mine = Some(parts[1].to_string()),
                _ => {}
            }
        }
    }
    let blob = |sha: &str| local(root, &["cat-file", "blob", sha]).map(|o| o.stdout);
    let target = crate::notes::safe_join(root, path)?;
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    match (remote, mine) {
        (Some(r), Some(m)) => {
            fs::write(&target, blob(&m)?).map_err(|e| e.to_string())?;
            let copy = conflict_name(root, path, stamp);
            let copy_abs = crate::notes::safe_join(root, &copy)?;
            fs::write(copy_abs, blob(&r)?).map_err(|e| e.to_string())?;
            Ok(Some(copy))
        }
        // One side deleted, the other edited: keep the edited text.
        (Some(only), None) | (None, Some(only)) => {
            fs::write(&target, blob(&only)?).map_err(|e| e.to_string())?;
            Ok(None)
        }
        (None, None) => Ok(None),
    }
}

/// "Ideas/Plan.md" -> "Ideas/Plan (conflict 2026-12-11 17.55).md", unique.
pub fn conflict_name(root: &Path, path: &str, stamp: &str) -> String {
    let p = PathBuf::from(path);
    let stem = p
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let ext = p
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();
    let dir = match path.rfind('/') {
        Some(i) => format!("{}/", &path[..i]),
        None => String::new(),
    };
    let mut n = 1;
    loop {
        let suffix = if n == 1 {
            String::new()
        } else {
            format!(" {n}")
        };
        let candidate = format!("{dir}{stem} (conflict {stamp}{suffix}){ext}");
        if !root.join(&candidate).exists() {
            return candidate;
        }
        n += 1;
    }
}

fn stamp() -> String {
    // Local time, readable, and safe in file names on Linux and Windows (no ':').
    chrono::Local::now().format("%Y-%m-%d %H.%M").to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::notes;

    struct World {
        _tmp: tempfile::TempDir,
        a: PathBuf,
        b: PathBuf,
        lock: Mutex<()>,
    }

    fn world() -> World {
        let tmp = tempfile::tempdir().unwrap();
        let remote = tmp.path().join("remote.git");
        fs::create_dir_all(&remote).unwrap();
        assert!(
            run(
                &remote,
                &["init", "-q", "--bare", "-b", "main"],
                LOCAL_TIMEOUT
            )
            .unwrap()
            .ok
        );
        let url = remote.to_string_lossy().into_owned();
        let a = tmp.path().join("a");
        let b = tmp.path().join("b");
        setup(&a, &url).unwrap();
        setup(&b, &url).unwrap();
        World {
            _tmp: tmp,
            a,
            b,
            lock: Mutex::new(()),
        }
    }

    fn read(root: &Path, rel: &str) -> String {
        notes::read_note(root, rel).unwrap()
    }

    #[test]
    fn notes_travel_between_devices() {
        let w = world();
        notes::write_note(&w.a, "Ideas/Plan.md", "from a\n").unwrap();
        let r = sync(&w.a, &w.lock).unwrap();
        assert!(r.committed && r.pushed);
        let r = sync(&w.b, &w.lock).unwrap();
        assert_eq!(r.changed, vec!["Ideas/Plan.md".to_string()]);
        assert_eq!(read(&w.b, "Ideas/Plan.md"), "from a\n");
        // Nothing new: a quiet no-op.
        let r = sync(&w.b, &w.lock).unwrap();
        assert_eq!(r, SyncResult::default());
    }

    #[test]
    fn same_note_edited_on_both_devices_keeps_both() {
        let w = world();
        notes::write_note(&w.a, "Plan.md", "base\n").unwrap();
        sync(&w.a, &w.lock).unwrap();
        sync(&w.b, &w.lock).unwrap();
        notes::write_note(&w.a, "Plan.md", "laptop words\n").unwrap();
        sync(&w.a, &w.lock).unwrap();
        notes::write_note(&w.b, "Plan.md", "desktop words\n").unwrap();
        let r = sync(&w.b, &w.lock).unwrap();
        assert_eq!(r.conflicts.len(), 1);
        assert!(r.pushed);
        let copy = &r.conflicts[0];
        assert!(copy.starts_with("Plan (conflict "), "{copy}");
        assert_eq!(read(&w.b, "Plan.md"), "desktop words\n");
        assert_eq!(read(&w.b, copy), "laptop words\n");
        assert!(!rebase_in_progress(&w.b));
        // The other device converges to the same two files.
        let r = sync(&w.a, &w.lock).unwrap();
        assert!(r.changed.contains(&"Plan.md".to_string()));
        assert_eq!(read(&w.a, "Plan.md"), "desktop words\n");
        assert_eq!(read(&w.a, copy), "laptop words\n");
    }

    #[test]
    fn edit_beats_delete() {
        let w = world();
        notes::write_note(&w.a, "Keep.md", "v1\n").unwrap();
        sync(&w.a, &w.lock).unwrap();
        sync(&w.b, &w.lock).unwrap();
        fs::remove_file(w.a.join("Keep.md")).unwrap();
        sync(&w.a, &w.lock).unwrap();
        notes::write_note(&w.b, "Keep.md", "v2 edited\n").unwrap();
        sync(&w.b, &w.lock).unwrap();
        assert_eq!(read(&w.b, "Keep.md"), "v2 edited\n");
        sync(&w.a, &w.lock).unwrap();
        assert_eq!(read(&w.a, "Keep.md"), "v2 edited\n");
    }

    #[test]
    fn different_notes_merge_cleanly() {
        let w = world();
        notes::write_note(&w.a, "One.md", "1\n").unwrap();
        notes::write_note(&w.b, "Two.md", "2\n").unwrap();
        sync(&w.a, &w.lock).unwrap();
        let r = sync(&w.b, &w.lock).unwrap();
        assert!(r.conflicts.is_empty());
        sync(&w.a, &w.lock).unwrap();
        for root in [&w.a, &w.b] {
            assert_eq!(read(root, "One.md"), "1\n");
            assert_eq!(read(root, "Two.md"), "2\n");
        }
    }

    fn bare(tmp: &Path) -> String {
        let remote = tmp.join("remote.git");
        fs::create_dir_all(&remote).unwrap();
        assert!(
            run(
                &remote,
                &["init", "-q", "--bare", "-b", "main"],
                LOCAL_TIMEOUT
            )
            .unwrap()
            .ok
        );
        remote.to_string_lossy().into_owned()
    }

    /// Desktop already has notes and syncs first; the laptop starts with its
    /// own Welcome note (different text) and its own history.
    #[test]
    fn second_device_with_its_own_notes_joins() {
        let tmp = tempfile::tempdir().unwrap();
        let url = bare(tmp.path());
        let (a, b, lock) = (tmp.path().join("a"), tmp.path().join("b"), Mutex::new(()));
        notes::write_note(&a, "Welcome.md", "old welcome\n").unwrap();
        notes::write_note(&a, "Work/Plan.md", "desk\n").unwrap();
        setup(&a, &url).unwrap();
        assert!(sync(&a, &lock).unwrap().pushed);
        notes::write_note(&b, "Welcome.md", "new welcome\n").unwrap();
        setup(&b, &url).unwrap();
        let r = sync(&b, &lock).unwrap();
        assert!(r.pushed, "{r:?}");
        assert!(r.changed.contains(&"Work/Plan.md".to_string()), "{r:?}");
        assert_eq!(read(&b, "Work/Plan.md"), "desk\n");
        sync(&a, &lock).unwrap();
        assert_eq!(read(&a, "Welcome.md"), read(&b, "Welcome.md"));
    }

    /// The laptop turns sync on first (pushing only its Welcome note), then
    /// the desktop with years of notes joins.
    #[test]
    fn desktop_with_notes_joins_after_laptop() {
        let tmp = tempfile::tempdir().unwrap();
        let url = bare(tmp.path());
        let (a, b, lock) = (tmp.path().join("a"), tmp.path().join("b"), Mutex::new(()));
        notes::write_note(&b, "Welcome.md", "welcome\n").unwrap();
        setup(&b, &url).unwrap();
        sync(&b, &lock).unwrap();
        notes::write_note(&a, "Welcome.md", "welcome\n").unwrap();
        notes::write_note(&a, "Work/Plan.md", "desk\n").unwrap();
        setup(&a, &url).unwrap();
        assert!(sync(&a, &lock).unwrap().pushed);
        let r = sync(&b, &lock).unwrap();
        assert_eq!(r.changed, vec!["Work/Plan.md".to_string()]);
    }

    /// The GitHub repo was created with a README, so it isn't empty.
    #[test]
    fn remote_with_readme_works() {
        let tmp = tempfile::tempdir().unwrap();
        let seed = tmp.path().join("seed");
        setup(&seed, "").unwrap();
        notes::write_note(&seed, "README.md", "# notes\n").unwrap();
        sync(&seed, &Mutex::new(())).unwrap();
        let remote = tmp.path().join("remote.git");
        let args = [
            "clone",
            "-q",
            "--bare",
            &seed.to_string_lossy(),
            &remote.to_string_lossy(),
        ]
        .map(String::from);
        let args: Vec<&str> = args.iter().map(String::as_str).collect();
        assert!(run(tmp.path(), &args, LOCAL_TIMEOUT).unwrap().ok);
        let a = tmp.path().join("a");
        notes::write_note(&a, "Plan.md", "x\n").unwrap();
        setup(&a, &remote.to_string_lossy()).unwrap();
        let r = sync(&a, &Mutex::new(())).unwrap();
        assert!(r.pushed, "{r:?}");
        assert_eq!(read(&a, "README.md"), "# notes\n");
    }

    fn ten_notes(root: &Path) {
        for i in 0..10 {
            notes::write_note(root, &format!("Note {i}.md"), &format!("text {i}\n")).unwrap();
        }
    }

    /// The bug that hid Austin's notes: git killed halfway through a rebase
    /// left the folder showing only some notes. The next sync must restore
    /// every note and finish, not commit the half-done state.
    #[test]
    fn interrupted_rebase_is_undone_not_committed() {
        let w = world();
        ten_notes(&w.a);
        sync(&w.a, &w.lock).unwrap();
        notes::write_note(&w.b, "Laptop.md", "hi\n").unwrap();
        sync(&w.b, &w.lock).unwrap();
        // Simulate the kill: start a rebase that stops halfway, and leave a lock.
        notes::write_note(&w.a, "Note 0.md", "desk edit\n").unwrap();
        local(&w.a, &["add", "-A"]).unwrap();
        local(&w.a, &["commit", "-q", "-m", "x"]).unwrap();
        local(&w.a, &["fetch", "-q", "origin"]).unwrap();
        let _ = run(
            &w.a,
            &["rebase", "-q", "--exec", "false", "origin/main"],
            LOCAL_TIMEOUT,
        );
        assert!(rebase_in_progress(&w.a));
        fs::write(w.a.join(".git/index.lock"), "").unwrap();
        let r = sync(&w.a, &w.lock).unwrap();
        assert!(r.pushed, "{r:?}");
        for i in 1..10 {
            assert_eq!(read(&w.a, &format!("Note {i}.md")), format!("text {i}\n"));
        }
        assert_eq!(read(&w.a, "Note 0.md"), "desk edit\n");
        assert_eq!(read(&w.a, "Laptop.md"), "hi\n");
    }

    #[test]
    fn missing_notes_are_never_committed_or_sent() {
        let w = world();
        ten_notes(&w.a);
        sync(&w.a, &w.lock).unwrap();
        sync(&w.b, &w.lock).unwrap();
        for i in 0..8 {
            fs::remove_file(w.a.join(format!("Note {i}.md"))).unwrap();
        }
        let err = sync(&w.a, &w.lock).unwrap_err();
        assert!(err.contains("remove 8 notes"), "{err}");
        // Still recoverable on this computer, and the laptop keeps everything.
        local(&w.a, &["checkout", "--", "."]).unwrap();
        assert_eq!(read(&w.a, "Note 3.md"), "text 3\n");
        sync(&w.b, &w.lock).unwrap();
        assert_eq!(read(&w.b, "Note 3.md"), "text 3\n");
        // Trashing a few notes (a move) and deleting a couple still syncs.
        notes::trash_entry(&w.a, "Note 1.md").unwrap();
        fs::remove_file(w.a.join("Note 2.md")).unwrap();
        assert!(sync(&w.a, &w.lock).unwrap().pushed);
    }

    #[test]
    fn a_mass_deletion_from_the_other_device_is_refused() {
        let w = world();
        ten_notes(&w.a);
        sync(&w.a, &w.lock).unwrap();
        sync(&w.b, &w.lock).unwrap();
        // Something outside TypePad pushes a commit that deletes everything.
        for i in 0..10 {
            fs::remove_file(w.a.join(format!("Note {i}.md"))).unwrap();
        }
        local(&w.a, &["add", "-A"]).unwrap();
        local(&w.a, &["commit", "-q", "-m", "oops"]).unwrap();
        local(&w.a, &["push", "-q", "origin", "HEAD:refs/heads/main"]).unwrap();
        let err = sync(&w.b, &w.lock).unwrap_err();
        assert!(err.contains("Sync paused"), "{err}");
        assert_eq!(read(&w.b, "Note 5.md"), "text 5\n");
        assert!(!rebase_in_progress(&w.b));
    }

    #[test]
    fn local_only_history_without_remote() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("notes");
        let i = setup(&root, "").unwrap();
        assert!(i.repo && i.remote.is_empty());
        notes::write_note(&root, "a.md", "x").unwrap();
        let r = sync(&root, &Mutex::new(())).unwrap();
        assert!(r.committed && !r.pushed);
    }

    #[test]
    fn nested_in_another_repo_gets_its_own() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(run(tmp.path(), &["init", "-q"], LOCAL_TIMEOUT).unwrap().ok);
        let root = tmp.path().join("notes");
        fs::create_dir_all(&root).unwrap();
        assert!(!info(&root).repo);
        assert!(sync(&root, &Mutex::new(())).is_err());
        setup(&root, "").unwrap();
        assert!(root.join(".git").exists());
    }

    #[test]
    fn rejects_option_like_urls() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(setup(tmp.path(), "--upload-pack=evil").is_err());
        assert!(setup(tmp.path(), "a b").is_err());
    }

    #[test]
    fn friendly_errors() {
        assert!(
            friendly("fatal: unable to access 'x': Could not resolve host: github.com")
                .starts_with("Offline")
        );
        assert!(friendly("git@github.com: Permission denied (publickey).").contains("sign in"));
        assert_eq!(friendly("hint: x\nfatal: boom\n"), "fatal: boom");
    }

    /// On Windows every process spawned without CREATE_NO_WINDOW flashes a
    /// console and steals focus. Every spawn must go through `no_console`.
    #[test]
    fn every_spawned_process_hides_its_console() {
        fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
            for e in fs::read_dir(dir).unwrap().flatten() {
                let p = e.path();
                if p.is_dir() {
                    walk(&p, out);
                } else if p.extension().is_some_and(|x| x == "rs") {
                    out.push(p);
                }
            }
        }
        let mut files = Vec::new();
        walk(
            &Path::new(env!("CARGO_MANIFEST_DIR")).join("src"),
            &mut files,
        );
        let needle = ["Command", "::new("].concat();
        for f in files {
            let src = fs::read_to_string(&f).unwrap();
            for (i, _) in src.match_indices(&needle) {
                let after: String = src[i..].lines().take(3).collect();
                assert!(
                    after.contains("no_console"),
                    "{} spawns a process without no_console",
                    f.display()
                );
            }
        }
    }

    #[test]
    fn conflict_names_are_unique() {
        let tmp = tempfile::tempdir().unwrap();
        let n1 = conflict_name(tmp.path(), "d/Plan.md", "S");
        assert_eq!(n1, "d/Plan (conflict S).md");
        notes::write_note(tmp.path(), &n1, "").unwrap();
        assert_eq!(
            conflict_name(tmp.path(), "d/Plan.md", "S"),
            "d/Plan (conflict S 2).md"
        );
    }
}
