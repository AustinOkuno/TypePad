# Lessons learned

Short, dated, actionable. Newest first. Each entry: what happened, the rule.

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
