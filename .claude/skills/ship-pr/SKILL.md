---
name: ship-pr
description: Open a TypePad PR from the session branch and auto-merge it once CI passes (autonomous mode).
---

# Ship a PR

1. Run the `verify-change` skill first.
2. Commit on the session's `claude/...` branch with a clear message; push with
   `git push -u origin <branch>`.
3. Create the PR with `gh api repos/AustinOkuno/TypePad/pulls -f title=... -f head=<branch> -f base=main -f body=...`.
   The body starts with the project attribution lines from the session
   context, then: what changed for Austin (plain language), decisions made,
   how it was tested.
4. Assign and request review from AustinOkuno (separate calls; best effort).
5. Autonomous mode: enable auto-merge
   `gh api -X PUT repos/AustinOkuno/TypePad/pulls/<n>/ccr/auto_merge -f merge_method=squash`.
   If auto-merge is unavailable, wait for green checks (subscribe to PR
   activity, never poll) and merge with
   `gh api -X PUT repos/AustinOkuno/TypePad/pulls/<n>/merge -f merge_method=squash`.
   Supervised mode ("peanut"): stop after opening the PR.
6. If CI fails, fix forward on the same branch. Never skip or delete a test to get green.
7. After merge: update `docs/ROADMAP.md` and `docs/LESSONS.md` in the next PR.
