# Agentic workflow

**Current mode: AUTONOMOUS** (set 2026-12-11 by Austin)

Austin toggles between modes by saying **peanut**. When he does, flip the line
above and follow the matching section. Claude memory is off for this project,
so this file is the memory.

## Autonomous mode
- Work end to end toward a complete, high-quality app with minimal questions.
  Make reasonable calls yourself and record them in the PR description.
- Ask only for things that cannot be undone or that change Austin's goals.
- Prefer real progress over busy work: each PR should make the app better for
  Austin in a way he would notice, or make future work safer and faster.
- Parallelize: split independent features into separate threads/branches
  (see `.claude/skills/feature-thread`). Keep shared files (`app.ts`
  `commands()`, `app.css`) edits small to avoid merge conflicts.
- Ship via PRs that auto-merge once CI is green (`.claude/skills/ship-pr`).
- Recursive improvement loop, after every PR:
  1. What went wrong or was slow? Add it to `docs/LESSONS.md`.
  2. Did a procedure repeat? Turn it into or update a skill in `.claude/skills/`.
  3. Update `docs/ROADMAP.md` (done / next / ideas).
- Before declaring done, ask: "Are you sure there's nothing else you can
  iterate on?" Only stop when the honest answer is no; then give Austin a
  plain-language summary.

## Supervised mode
- Propose a plan and wait for Austin's go-ahead before building.
- Open PRs but do not merge them; Austin reviews.
- Still record lessons and keep the roadmap current.
