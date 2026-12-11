---
name: feature-thread
description: Plan and brief an independent TypePad feature so a parallel thread can build it without merge conflicts.
---

# Brief a parallel feature thread

Use when splitting roadmap items across parallel threads.

1. Pick features that touch different files. Good splits for TypePad:
   spellcheck (`src/editor/spell*`, Rust webview setup), dictation
   (`src-tauri/src/dictation.rs`, `src/ui/dictation.ts`), sync
   (`src-tauri/src/sync.rs`, `src/ui/sync.ts`).
2. Shared hot spots: `src/app.ts` (`commands()`, `bindKeys()`),
   `src/styles/app.css`, `src-tauri/src/lib.rs` (`generate_handler!`),
   `Cargo.toml`. Tell each thread to keep edits there to a few added lines
   and to rebase on `main` right before opening the PR.
3. The brief must include: goal in Austin's words, acceptance criteria,
   files to own, tests to add, and "read CLAUDE.md, docs/WORKFLOW.md,
   docs/LESSONS.md first".
4. Each thread ships with the `ship-pr` skill and appends its own lessons.
