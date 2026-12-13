---
name: ui-screenshot
description: Screenshot the TypePad UI in a headless browser to check layout and themes without Tauri.
---

# Screenshot the UI

The UI runs in a plain browser with the in-memory backend, so no Tauri is needed.

1. Start the dev server in the background: `npx vite --port 1420`.
2. Write a short Playwright script (CommonJS, `require('playwright')`, the
   preinstalled Chromium needs no options) that:
   - opens `http://localhost:1420`, runs `localStorage.clear()` and reloads,
   - waits for `.home .tile` (the app opens on the files screen; click a
     tile or press Ctrl+N to reach the editor),
   - drives the feature (keyboard shortcuts, palette, etc.),
   - can switch theme with `window.typepad.updateSettings({ theme: 'light' })`,
   - saves PNGs at deviceScaleFactor 1 for yourself (2 for anything shown to Austin).
3. Read the PNGs and check: nothing overflows, text is readable in every theme
   (`THEMES` in `src/settings.ts`), overlays are not clipped, the page still feels calm.

`window.typepad` is the `App` instance: `editor`, `settings`, `commands()`.

## The real desktop app (WebKitGTK)
To check rendering in the actual Tauri webview (fonts, checkboxes, scrollbars):

1. `npx tauri build --bundles deb` (or `cargo build --release` in `src-tauri`).
2. Script that starts the binary with a throwaway home, waits, and grabs the screen:
   ```bash
   HOME=/tmp/home XDG_CONFIG_HOME=/tmp/home/.config src-tauri/target/release/typepad &
   sleep 8; import -window root /tmp/real.png; kill $!
   ```
3. Run it with `xvfb-run -a -s "-screen 0 1200x800x24" ./script.sh` (install
   `xvfb` via apt if missing). Ignore the libEGL DRI3 warnings.
4. Notes are written to `/tmp/home/TypePad/` (no XDG Documents dir there), which
   also proves the Rust commands and IPC work.
