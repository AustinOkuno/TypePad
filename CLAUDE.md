# TypePad: instructions for Claude

TypePad is Austin's personal desktop writing app for Linux Mint and Windows
(he uses both, synced): a blend of
Google Docs' writing comforts and a plain text editor's calm. Read this file,
then `docs/WORKFLOW.md` and `docs/LESSONS.md`, before doing anything.

## Product rules (from Austin)
- One look: the dark Graphite colours (Austin chose it; no theme picker).
  Quiet UI: in the writing view one slim Docs-style toolbar (Austin picked its
  buttons: zoom, Normal text, font, size, B/I/U, text colour, highlight, align,
  line spacing, checklist, bullets, numbers, More). No other toolbars or
  ribbons; everything else lives in the command palette.
- Two screens, no sidebar: the **files screen** (home: folders and notes as
  tiles, like a file manager; drag to move) and the **writing view** (one note,
  full screen, title top-left beside the back arrow, Alt+Left returns). Like
  opening a Google Doc.
  No command-palette button on screen: Ctrl+Shift+P opens it.
- No page breaks, no ruler, no "pages". One endless, centered column.
- Default font **DejaVu Sans Mono**, with other font choices in Settings.
- Smart typing: `- `, `* `, `1. `, `[] `, `# `, `> ` and Docs shortcuts
  (Ctrl+B/I/U, Ctrl+Shift+7/8/9, Ctrl+Alt+1..6, Ctrl+K, Ctrl+F/H, Ctrl+\).
- Notes are plain Markdown files in one folder. Never lock data in. Formatting
  Markdown can't express (colour, font, size, align, spacing) is saved as a
  one-line HTML paragraph inside the .md (`src/editor/styles.ts`).
- Pictures: Ctrl+V saves the image as a file in `images/` in the notes folder and links it
  with ordinary Markdown (`src/images.ts`). The files screen leaves that folder out.
- Spelling: red underline; left-click the word for a suggestion card, right-click for the full menu.
  Nothing is ever deleted for good: "delete" moves to `.trash/`.
- Wanted next: spellcheck with red underlines + right-click suggestions,
  autocorrect, offline dictation, sync across devices (git and/or Syncthing),
  a `.deb` for Mint. See `docs/ROADMAP.md`.

## Workflow mode
Autonomous mode is described in `docs/WORKFLOW.md`. The keyword **peanut**
from Austin toggles it. Current state is recorded at the top of that file;
update it when Austin toggles.

## Architecture
- `src/` TypeScript UI (no framework), Vite. Entry `src/main.ts` -> `App` in `src/app.ts`.
  - `src/editor/` TipTap v3 extensions: Docs shortcuts, smart typing, find/replace.
  - `src/backend/` `Backend` interface. `TauriBackend` calls Rust; `MemoryBackend`
    (localStorage) lets the whole UI run in a plain browser for tests and screenshots.
  - `src/ui/` files screen (`home.ts`), palette/dialogs/menus, find bar, bubble, settings.
- `src-tauri/` Rust (Tauri v2). `notes.rs` does all file IO with path validation
  (`safe_join`); `settings.rs` stores JSON in the app config dir; `sync.rs`
  runs the system git CLI for sync (`src/sync.ts` decides when; see `docs/SYNC.md`).
- Markdown in/out via `@tiptap/markdown` (`contentType: 'markdown'`, `editor.getMarkdown()`).

## Commands
- `npm run dev` UI in browser (memory backend) at http://localhost:1420
- `npm run tauri dev` real desktop app
- `npm run typecheck && npm test` TS types + Vitest (happy-dom)
- `npx playwright test --trace off` E2E against the dev server
- `cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test`
- `npx tauri build --bundles deb` produces `src-tauri/target/release/bundle/deb/*.deb`
- Windows installer (`--bundles nsis`) is built only in CI (`installers.yml`, windows-latest)

## Conventions
- Every feature lands with tests: Vitest for editor logic, Playwright for UI
  flows, `cargo test` for file IO. Use the `verify-change` skill before a PR.
- Keep the UI quiet. If a feature needs a button, prefer a palette command
  plus a shortcut. Add new commands to `App.commands()`.
- Keyboard shortcuts must match Google Docs where Docs has one.
- Write lessons to `docs/LESSONS.md` the moment you hit a wall.
- Everything must work on Linux and Windows: no Unix-only commands or paths,
  file names valid on both, per-OS help text.
