# Syncing notes between devices

Your notes are plain Markdown files in one folder, so there are two good ways
to keep them the same on every computer. Pick one.

## Option 1: Git sync (built into TypePad)

TypePad turns the notes folder into a git repository and, using the `git`
already on your computer, commits, pulls (`--rebase`) and pushes:

- every few minutes (Settings > Sync, default 5 minutes),
- when the TypePad window gets focus (at most every 30 seconds),
- when you close TypePad (capped at 10 seconds so closing never hangs),
- whenever you press **Ctrl+Alt+S** or click the status in the top bar.

The top bar shows **Synced**, **Syncing…**, **Offline** or **Sync failed**
(hover for details). It is hidden while sync is off. **Local only** means no
repo URL is saved on this computer: changes are kept in local history but
never leave it. Paste the URL in Settings > Sync to fix that.

### Set up (first computer)

1. Install git if needed: Mint `sudo apt install git`; Windows: install
   [Git for Windows](https://git-scm.com/download/win) (defaults are fine,
   it includes the sign-in helper).
2. Create an **empty, private** repository, for example on GitHub
   (`notes`, no README).
3. Make sure git can sign in without a password prompt, either:
   - **SSH**: add your SSH key to GitHub, then use the `git@github.com:you/notes.git` URL, or
   - **HTTPS**: Mint: `sudo apt install gh`, `gh auth login`, `gh auth setup-git`,
     then use the `https://github.com/you/notes.git` URL. Windows: Git for
     Windows signs in through the browser the first time you run
     `git ls-remote https://github.com/you/notes.git` in a terminal.
4. In TypePad open Settings (Ctrl+,), paste the URL under **Sync** and press
   **Turn on sync**.

Leave the URL empty and press Turn on sync to keep a local history only
(every change is still committed, so you can go back with any git tool).

### Second computer

Install TypePad, choose an empty notes folder (or keep the default), paste the
same URL and press **Turn on sync**. Your notes arrive on the first sync.

### Mint and Windows together

Sync works the same on both. TypePad always writes plain `\n` line endings and
tells git not to convert them, so notes don't show up as "changed" just from
moving between systems. Note names never use characters Windows forbids
(`: * ? " < > |`), so every note checks out on both. Notes live in
`Documents\TypePad` on Windows and `~/Documents/TypePad` on Mint.

### Conflicts never lose text

If the same note changed on both computers between syncs, TypePad keeps
**this computer's** text in the note and saves the **other computer's** text
beside it as `Name (conflict 2026-12-11 17.55).md`. Read both, merge by hand,
and move the copy you don't need to the trash.

- A note edited on one computer and trashed on the other is kept (the edit wins).
- If you type while a sync brings in a new version of the open note, your
  typing stays in the editor and the incoming version becomes a conflict copy.
- If TypePad is killed mid-sync, the next sync undoes the half-finished step
  first (`git rebase --abort`), so nothing is lost.

### Good to know

- Empty folders don't sync (git only tracks files) until they contain a note.
- `.trash/` syncs too, so trashed notes are recoverable on every computer.
- TypePad never asks for passwords: git runs with prompts disabled. If sign-in
  fails, the status says so; fix it in a terminal with `git -C ~/Documents/TypePad push`.

## Option 2: Syncthing (no git, no account)

[Syncthing](https://syncthing.net) copies the folder directly between your
computers over your network, with no server or account.

1. On each computer install Syncthing (Mint: `sudo apt install syncthing`,
   then `systemctl --user enable --now syncthing`; Windows: the installer from
   syncthing.net) and open http://127.0.0.1:8384.
2. On one computer, **Add Remote Device** with the other's device ID
   (Actions > Show ID), and accept on the other.
3. **Add Folder** pointing at your notes folder (Settings > Notes folder in
   TypePad, `~/Documents/TypePad` by default) and share it with the other device.
4. Leave TypePad's git sync **off**. TypePad already reloads a note when it
   changes on disk and you come back to the window.

Syncthing names conflicts `Name.sync-conflict-<date>-<id>.md`; they show up in
the sidebar like any note. Add `.git` to Syncthing's ignore patterns if you
ever turn git sync on as well (using both at once is not recommended).
