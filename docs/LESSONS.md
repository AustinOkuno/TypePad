# Lessons learned

Short, dated, actionable. Newest first. Each entry: what happened, the rule.

## 2026-12-12 Windows
- **Shelling out to Unix tools breaks on Windows** (`date`, `/etc/hostname`).
  Rule: use Rust crates (`chrono`) or env vars with a Windows fallback
  (`COMPUTERNAME`), and keep install hints per-OS (`sync::install_git_hint`).
- **Windows bundles need `icons/icon.ico` listed in `bundle.icon`.**
- **Fonts aren't on every OS.** DejaVu is bundled via `@fontsource/dejavu-mono`
  (family "DejaVu Mono") as a fallback after the system "DejaVu Sans Mono".
- **Note names must be valid on every synced OS**: `slugTitle` strips
  `: * ? " < > |`, trailing dots, and avoids CON/NUL/COM1-style names.
- We can't run Windows here; the `windows` CI job (unit + `cargo test` on
  windows-latest) and the `Build installers` Windows job are the test.

## 2026-12-12 Packaging
- **Tauri's .deb only declares webkit/gtk as dependencies**, not libraries
  that crates pull in (dictation's cpal needs libasound). Rule: after adding a
  native crate, run `ldd src-tauri/target/release/typepad` and add any new
  system library to `bundle.linux.deb.depends` (use `libasound2t64 |
  libasound2` style alternatives so Mint 21 and 22 both work).
- **Installing the .deb in the container is a real test**: `apt-get install
  ./TypePad_*.deb`, then run `/usr/bin/typepad` under xvfb.

## 2026-12-12 Version history
- **`git log --follow` finds renames by content similarity.** One-line test
  notes ("v1" -> "v3") never count as the same file. Rule: test rename-following
  with realistic multi-line notes.
- **`cargo fmt` reflows code, so a later exact-text replace can silently miss.**
  Rule: after scripted edits to Rust, grep that the change landed before
  running tests (cost a confusing test failure here).

## 2026-12-12 Sidebar personalization
- **Debounced settings were lost on quit.** A change made <300 ms before
  closing (or a reload in e2e) never reached disk. Rule: anything debounced
  must have a flush that runs from `App.flush()` (which close/unload call).
- **Persisted paths go stale on rename/trash.** Pinned paths are remapped in
  `renamePath` and dropped in `trashEntry` (`remapPaths` / `dropPaths`). Any
  new setting that stores note paths must hook the same two places.
- **Local release builds now need `libasound2-dev libclang-dev cmake`**
  (dictation: cpal + whisper.cpp). CI has them; a fresh container doesn't.

## 2026-12-11 Dictation
- **The status bar was off-screen** in windows shorter than the note: the
  `#app` grid's implicit row grew with content. Rule: grid/flex app shells need
  `minmax(0, 1fr)` rows (or `min-height: 0`); e2e now checks `toBeInViewport()`.
- **Native deps for Rust**: whisper-rs builds whisper.cpp (needs `cmake`,
  `libclang-dev`), cpal needs `libasound2-dev`. Add apt packages to both CI
  and the release workflow in the same PR as the crate.
- **cpal streams are not `Send`.** Keep the stream on its own thread and talk
  to it over channels; the Tauri state holds only the handle.
- **Hugging Face isn't reachable from the cloud sandbox**, so whisper can't be
  run end to end here. Download logic is tested against a local HTTP server;
  `cargo test -- --ignored` with `TYPEPAD_WHISPER_MODEL` checks real models.
- **Browser fakes for hardware features**: the memory backend's dictation is
  off unless `localStorage['typepad.fakeDictation']` is set, so e2e can script
  mic/no-mic/download paths and the dev server stays honest.

## 2026-12-11 Polish
- **Don't reuse a branch after its PR is squash-merged**: catching it up needs a
  force-push, which the environment blocks. Rule: start each PR on a fresh
  `claude/<topic>-<timestamp>` branch from the latest `origin/main`.
- **Parallel threads collide on `extensions.ts`, `app.css` and LESSONS.md.**
  The conflicts were all "keep both" appends. Rule: merge `origin/main` into
  the PR branch right before merging, and add new CSS/extension entries at
  the end of their lists.
- **Tauri `WebviewWindow::print()` opens the GTK print dialog** with "Print to
  File" (PDF) on Linux; verified headless with `xdotool key ctrl+p` under
  xvfb. Check `@media print` CSS with Playwright `emulateMedia({ media: 'print' })`.
- **`onCloseRequested` destroys the window itself** after the handler resolves,
  so it needs the `core:window:allow-destroy` capability. Register only ONE
  close handler (`App.syncOnClose`): a second one destroys the window as soon
  as it finishes, cutting the other's work short.
- **A debug Tauri build loads the Vite dev server** (devUrl), so start
  `npx vite --port 1420` before running `target/debug/typepad`. Debug builds
  take ~1 min vs ~6 min for the LTO release build: use them for smoke tests.

## 2026-12-11 Sync
- **A disabled button drops focus to `<body>`, so Escape stopped closing the
  dialog** (overlay keydown listens on the overlay). Rule: in dialogs, guard
  busy buttons with a flag or `aria-disabled`, never `disabled` on the button
  that was just clicked.
- **During `git rebase`, "ours" (stage 2) is the upstream and "theirs"
  (stage 3) is the local commit.** It's the reverse of merge. Conflict code
  reads stages with `git ls-files -u` and names them `remote`/`mine`.
- **Git must not discover a repo above the notes folder** (e.g. a dotfiles
  repo in `$HOME`). Check `root/.git` directly and set `GIT_CEILING_DIRECTORIES`.
- **Run git non-interactively from a GUI**: `GIT_TERMINAL_PROMPT=0`,
  `GIT_EDITOR=true`, `-c commit.gpgsign=false`, stdin null, and a timeout on
  every call, or a credential prompt hangs sync forever.
- **Tauri `onCloseRequested` destroys the window after the async handler**
  and needs `core:window:allow-destroy` in capabilities.
- **Test sync with real git**: a bare repo in a tempdir plus two folders as
  two "devices" (see `sync.rs` tests). Fast (~2s) and closer to reality than mocks.

## 2026-12-11 Spellcheck + autocorrect
- **Chose JS spellcheck (nspell + bundled en_US) over WebKitGTK's native one.**
  Native gives a GTK context menu that ignores the app theme, keeps "learned"
  words inside enchant, and can't run in the browser build, so none of it is
  testable in Vitest/Playwright. Rule: prefer features that run in the
  MemoryBackend browser build; that is where all our tests live.
- **TipTap v3 input rules insert the typed character first** (`insertText: true`
  from `handleTextInput`), so `range.to` already includes it. On Enter the
  character is *not* inserted, and a rule that returns steps swallows the new
  line. Rule: in a rule that ends on a boundary character, skip `'\n'`.
- **Backspace undoes any TipTap input rule for free** (`undoInputRule` runs
  first in the core keymap). Build "undo this auto-change" features as input rules.
- **`dictionary-en` only exports `index.js`** (which uses `fs`). Import the
  files with a relative `../../node_modules/dictionary-en/index.dic?raw`
  dynamic import; works in Vite and Vitest and becomes a lazy chunk.
- **Hunspell en_US lacks everyday words** like `ok`, `todo`, `url`, so a
  jotting note looked noisy. Check a list of common informal words against the
  dictionary and add the missing ones (`EXTRA_WORDS`).
- **Vitest swallows `console.log` from passing tests here.** To inspect data,
  write it to a file in /tmp from the test.

## 2026-12-11 Scaffold
- **Tauri bundle `category` must be one of its fixed names** ("Office" fails
  with "invalid category"; use "Productivity"). The error only appears at the
  very end of a long release build, so validate config changes with a bundle
  build before pushing.
- **Repo settings can't be changed from this environment** (enabling GitHub
  auto-merge was refused). Merge with the PR merge API once checks pass.
- **The real app can be smoke-tested headless**: run the release binary under
  `xvfb-run` and screenshot with `import` (see `ui-screenshot` skill).
- **TipTap `commands.focus()` is deferred by a frame.** Fast typing right after
  moving focus (title -> body) landed in the wrong field. Rule: when focus must
  move before the next keystroke, call `editor.view.focus()` synchronously
  (see `App.focusEditorStart`).
- **Async "new note" races with typing in e2e.** Playwright types faster than
  a human. Rule: in e2e, wait for the UI state a human would see
  (`toBeFocused()`, `toHaveValue`) before typing.
- **Input rules only fire on real text input.** In Vitest, simulate typing
  through `view.someProp('handleTextInput', ...)` (see `tests/smartTyping.test.ts`);
  `insertContent` will not trigger them.
- **TipTap adds a trailing empty paragraph** (TrailingNode), so
  `getMarkdown()` can end with `\n\n`. Compare `.trim()` in tests.
- **`[] ` already works** with TipTap's TaskItem input regex; no custom rule needed.
- **The GitHub repo started empty.** A PR needs a base branch, so `main` was
  seeded with a one-file initial commit first.
- **Python string replace in a test file also replaced the helper's own body**
  and caused infinite recursion. Rule: when bulk-editing, check helpers you
  just wrote aren't matched by the pattern.
- **Run the UI in a plain browser.** The `MemoryBackend` lets Playwright test
  and screenshot everything without Tauri; keep it feature-complete.
- **TipTap editors left alive in Vitest fire timers after happy-dom tears
  down** ("document is not defined", flaky, 1 in ~5 runs). Rule: always
  `destroy()` editors in `afterEach`, and don't call `focus()` in unit tests.

## 2026-12-13 Files screen redesign
- **Austin's Windows screenshot showed a blank writing area** that never
  reproduced on Linux. Startup errors were only logged, so nothing explained
  it. Rule: fatal startup errors now render as a visible overlay
  (`showFatal` in `main.ts`); never leave a silent blank window.
- **Playwright `hasText` is a case-insensitive substring match.** "Ideas"
  matched a tile named "App ideas", and "Work" matched a note whose meta line
  said "Work · Just now". Rule: in e2e use the `tile()` helper in
  `e2e/helpers.ts` (exact name match), and click folders via `.tile.is-folder`.
- **Cache keyed only by path goes stale.** Note previews cached by path showed
  an empty preview after the note was written. Rule: key caches of file
  content by path *and* `modified` (ms).
- **Don't auto-focus the first tile on load.** It looked selected for no
  reason. Focus the grid container; the first arrow key picks a tile.
- **Don't show the same note twice on one screen.** Recent now leaves out
  notes already visible (root notes and pinned ones).
- **Show options, then let Austin cut.** Seven themes were built; Austin kept
  only Graphite and asked to drop the on-screen palette button. Rule: fewer
  choices and fewer buttons; offer variants as screenshots, ship one.
- **Austin wants one list, not sections.** Recent / Folders / Notes headings
  read as clutter. Rule: one grid per folder, ordered by last edit, folders
  mixed with notes. Changing a default that is saved in settings needs a new
  key (`sortBy` became `homeSort`), or old saved values keep the old behavior.

## 2026-12-13 Docs toolbar
- **Never run prettier on this repo.** There is no prettier config; it
  rewrote all of `app.ts` to double quotes. Edit by hand and keep the style.
- **Styles Markdown can't hold go in as HTML, per paragraph.** `@tiptap/markdown`
  parses HTML blocks through the schema (`generateJSON`), so a styled
  paragraph rendered with `getHTMLFromFragment` round-trips losslessly, even
  inside list items. Don't wrap only the span: Markdown inside an inline HTML
  span is not parsed back.
- **nspell's suggestion order is arbitrary** ("wrld" gave "weld" first). The
  card shows only one fix, so `src/spell/rank.ts` re-ranks.
- **Two quick Playwright clicks on the same spot are a double-click** and
  select the word. Wait ~600 ms or click elsewhere between them.
- **Native `<select>` menus follow the OS theme** (a white GTK list on Mint).
  Use our own dropdown menus in themed UI.

## 2026-12-15 Sync "did nothing" between Windows and Mint
- **A status must never claim more than happened.** With no remote URL the
  top bar said "Synced", so Austin believed both computers were syncing when
  each only kept local history. Rule: name the weaker state plainly
  ("Local only") and say in the tooltip how to fix it.
- **Windows GUI apps flash a console for every child process.** Spawn git
  with `CREATE_NO_WINDOW` (`no_console` in `sync.rs`), and don't pass Unix
  paths like `/dev/null` to git (use `--stdin` with null stdin).

## 2026-12-16 Windows froze during sync
- **The console-flash fix never reached Austin.** The installer upload after
  the merge failed (artifact quota), so his Windows build was still the old
  one. Rule: after merging a native fix, check that "Build installers"
  produced artifacts for that commit before telling Austin it's fixed.
  PR builds no longer upload installers, and artifacts expire after 14 days.
- **Plain `fn` Tauri commands run on the UI thread.** A save that waited for
  the sync's file lock froze the window. Rule: file and git commands use
  `#[tauri::command(async)]` or `async fn` + `spawn_blocking`.
- A test (`every_spawned_process_hides_its_console`) fails if any
  `Command::new` skips `no_console`.

## 2026-12-17 Notes went missing after the first Windows + Mint sync
- **Never kill git while it rewrites the working tree.** A 30 s timeout on
  `git rebase` could stop it halfway, leaving the folder showing only part
  of the notes. Local git now gets 10 minutes, a stale `index.lock` is
  cleared, and sync refuses to continue if an interrupted rebase can't be
  undone.
- **Guard against mass deletion at every step.** Nothing in TypePad deletes
  notes (trash is a move), so a commit, pull or push that removes 5+ notes
  and more than half of them is a bug: sync now refuses it and leaves both
  computers untouched.
- **The real cause was a moved folder.** Austin moved the notes folder in the
  file manager; TypePad silently created an empty one at the old path, which
  looked like every note was gone. Rule: when a folder TypePad used before
  is missing, ask where it went (`askMissingFolder`), never start empty.
- Ask for `git log`/`git show --stat` output before assuming sync deleted
  anything: here git showed all 23 notes intact within one round trip.

## 2026-12-22 Moved notes folder looked empty again
- **The "not found" check only ran at launch, and the app recreated the
  folder.** Austin renamed `projects` to `Projects` with TypePad open; the
  next window focus listed the old path, and `list_tree` ran
  `create_dir_all`, so at the next launch the old path existed (empty) and no
  prompt appeared. Rule: Rust commands never create the notes folder
  (`existing_root`), only `create_notes_dir` does (first run, or the user
  chooses a new folder). The app checks on focus too, and also asks when a
  folder that had notes (`notesSeen`) is suddenly empty.

## 2026-12-23 Pasting pictures
- **WebKitGTK gives the page no image data on paste.** A screenshot arrives as
  a paste event with no types and no files, so code that passed in Chromium
  did nothing in the real Linux app. `clipboard.rs` reads it through GTK.
  Rule: test anything touching the clipboard in the real app: `xvfb-run`, put
  data on it with `xclip -selection clipboard -t image/png`, then
  `xdotool key ctrl+v`.
- **Match the crate version Tauri already uses** (`gtk` in `Cargo.lock`).
  Asking for an older one made cargo silently downgrade and drop unrelated
  packages. If it happens: `git checkout Cargo.lock` and build again.
- **Word and Excel put a snapshot image next to copied text.** Only paste the
  image when the HTML beside it has no text (`clipboardPictures`).
- **ProseMirror parses the clipboard HTML before `handlePaste` runs.** To
  decide first, use `handleDOMEvents.paste`.
- Known limit: `@tiptap/markdown` drops the link around a linked picture
  (`[![x](a.png)](url)`) when the note is saved; the picture itself stays.
