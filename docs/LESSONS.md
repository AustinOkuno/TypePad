# Lessons learned

Short, dated, actionable. Newest first. Each entry: what happened, the rule.

## 2026-12-11 Polish
- **Tauri `WebviewWindow::print()` opens the GTK print dialog** with "Print to
  File" (PDF) on Linux; verified headless with `xdotool key ctrl+p` under
  xvfb. Check `@media print` CSS with Playwright `emulateMedia({ media: 'print' })`.
- **`onCloseRequested` destroys the window itself** after the handler resolves,
  so it needs the `core:window:allow-destroy` capability.
- **A debug Tauri build loads the Vite dev server** (devUrl), so start
  `npx vite --port 1420` before running `target/debug/typepad`. Debug builds
  take ~1 min vs ~6 min for the LTO release build: use them for smoke tests.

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
