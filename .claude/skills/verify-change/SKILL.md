---
name: verify-change
description: Run every TypePad check (types, unit, e2e, Rust) and look at the UI before opening or updating a PR.
---

# Verify a TypePad change

Run from the repo root. Stop at the first failure, fix, and re-run only what failed.

1. `npm run typecheck`
2. `npm test` (Vitest: editor logic, markdown round trips, find/replace, smart typing)
3. `npx playwright test --trace off` (starts `npm run dev` itself; memory backend)
4. If `src-tauri/` changed:
   `cd src-tauri && cargo fmt && cargo clippy --all-targets -- -D warnings && cargo test`
   (needs `libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libasound2-dev libclang-dev cmake`
   installed via apt; the first build compiles whisper.cpp and takes ~2 min)
5. If the UI changed, use the `ui-screenshot` skill and actually look at the
   screenshots of the files screen and the writing view.
6. Add a test for the new behaviour if none covers it. A feature without a
   test is not done.

If something surprised you, add a line to `docs/LESSONS.md` now.
