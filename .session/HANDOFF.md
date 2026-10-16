# Session handoff

## Goal

Develop everything from the parked `wip/onboarding-home-profiles` design (Home as "who are you meeting?", profiles as recurring calls) plus the owner's new in-call notes idea, starting from the refinement brief.

## Mode

idea (brief written; owner will refine it in another AI before specs and code)

## Where we stopped

- Last done: wrote and committed `docs/specs/2026-10-15-home-profiles-recurring-calls.md` (refinement brief, 465 lines). It covers sections A–H, data/IPC changes, 6 open questions and a 4-PR delivery plan.
- Next:
  - Ask the owner whether they refined the brief. Then start **PR A** (brief §2–§3: remove the six setting rows from `apps/desktop/src/renderer/src/features/home/home-page.tsx:478-762`, add the read-only defaults footer line, sidebar DEFAULTS block, Start `⌘↵`) on a **Sonnet** subagent in its own worktree from `origin/main`.
  - PR A was offered but not yet explicitly green-lit; confirm first.

## Decided

- **Owner answers to the 7 improvement points (2026-10-15).** Settled; do not reopen.
  1. "Left open" v1 = last session's unchecked reminders + last digest's `## Open items`. Liked.
  2. Answer location per call comes from the profile, not Home. Liked.
  3. Card meta "Call N · last <date>". go.
  4. Free-text tags, which enable dynamic filtering.
  5. `.md` notes only.
  6. A single `profiles:list` with counts.
  7. A last-call memory line; the profile is framed as a recurring call.
- **New feature requested by the owner: in-call notes.** A simple notes pad in the panel, saved with the session and kept as history (brief §8).
- **Split into 4 PRs**, from brief §12. PR B–D need a spec + ADRs (tags, carried items, session notes) before code.
  - A: settings out of Home.
  - B: tags, call count, summary DTO.
  - C: the "Yui will bring" panel.
  - D: in-call notes.
- **Recurring-call memory already exists.** `profiles/<slug>/history.md` holds the last 20 digests and is already sent to Asks (`apps/desktop/src/main/ai/ask-session.ts:289`), so no new "series" entity.
- **Standing rules.** Execution subagents run on Sonnet. Design/spec work runs on Opus 5, Fable or astra-gpt-6, and the owner chooses (ask). Durable artifacts are in English, chat in Spanish.

## Open

- The model for the PR B–D specs (Opus 5 / Fable / astra-gpt-6). Not answered.
- The brief's 6 open questions (§11):
  1. Notes as a tab or a section.
  2. Notes into `history.md` automatically.
  3. "Left open" default unchecked.
  4. One tag or several.
  5. What counts as a call.
  6. Show the carried item's origin date.
- PR #89 (`wip/onboarding-home-profiles`, draft): close it and delete the branch?
  - It only holds a `wip: session checkpoint` with the old HANDOFF + 10 design screenshots in `.session/design/`. No code.
  - Its design is mostly shipped: #95 wizard, #90 Parakeet download, #132 Home states.
  - If closing, first save the screenshots to a backlog issue. Not answered.
- PR #139 (`fix/profile-note-update`, notes saving under any listed filename) is OPEN and MERGEABLE, with verify green on current main. It waits for the owner's merge.
- Assist prompt follow-ups from the demo analysis, not started:
  - Fix 1: tell Assist which questions it already answered.
  - Fix 3: accept "me" questions when CALL has no speech.
  - A replay eval suite of recorded call audio should come first, owner's idea.
  - Automatic recap checkpoints (milestones) need a spec.
- The owner wants to demo Assist by playing a recording of themselves asking questions, so the questions arrive on the CALL channel.

## State

- Branch `docs/home-profiles-brief`, PR: see the draft PR for this branch.
- Committed: `8810bae docs(specs): brief for Home, profiles as recurring calls and in-call notes`, on top of `origin/main` `17a6e11`. The rail stack #134–#137 is merged to main.
- Uncommitted at park time: nothing.
- Local worktrees on the parking machine, which the other machine won't have:
  - `../ia-home-brief`: this branch.
  - `../ia-onboarding`: #89 checkpoint, untouched.
  - `../ia-note-fix`: #139, pushed.
- The main checkout is on `main`.

## For the agent

- Original requests, verbatim:
  - "perfecto entonces trabajremos quiero desarrollar todo lo de esta rama. hay algo que podamos mejorar de eso?"
  - Then: "generame un .md file con toda la explicacion de cada uno. pero muy detallado quiero que expliques todos los parametros de lo que tratamos de hacer para hacerle un refine en otra ia"
- Files in play:
  - `docs/specs/2026-10-15-home-profiles-recurring-calls.md`
  - `apps/desktop/src/renderer/src/features/home/home-page.tsx`
  - `apps/desktop/src/renderer/src/features/base/sidebar.tsx`
  - `apps/desktop/src/shared/types/profiles.ts`
  - `packages/overlay-core/src/frontmatter.ts`
  - `packages/overlay-core/src/digest.ts`
  - `apps/desktop/src/main/checklist/session-checklist-store.ts`
  - `apps/desktop/src/shared/types/session-window.ts` (`PANEL_TABS`)
- Design screenshots: `.session/design/*.png` on branch `wip/onboarding-home-profiles` (commit 30e7aed).
- Check command: `bun run verify` (repo root). Result at park time: exit 0, 8/8 turbo tasks (lint, format, build, check-types, tests; desktop 161 files passed, 1 skipped).
- Conventions to keep:
  - Read `docs/progress.md` before touching `apps/desktop`.
  - Never leave the main checkout on a feature branch (it runs the live app); use one worktree per subagent and run `bun install` in it.
  - `progress.md` conflicts: keep both sides.
  - Name the model before every dispatch.
  - Ask design questions in prose with numbered options, implications, the counterargument and a recommendation.
