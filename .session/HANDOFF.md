# Session handoff

## Goal

Redesign the desktop app so Home stops showing every setting on each launch (settings become defaults), add a short first-run setup wizard, and add profile cards with a "Yui will bring to this call" panel — per the owner's design screenshots in `.session/design/`.

## Mode

idea (design proposed, awaiting the owner's answers; no code written)

## Where we stopped

- Last done: mapped today's code against the design and sent the owner a design reply (path: architectural) with 3 options and 7 gaps; the owner has not answered yet.
- Next: get the owner's reply to the 7 gaps below (gap 7, the design model, has no default). Then create a backlog issue (`gh issue create --label backlog`) with the design in text (the screenshots in `.session/design/` disappear when this checkpoint is undone — attach or describe them in the issue first), and start PR A and PR B on Sonnet subagents, each in its own worktree.

## Decided

- The recommended split is three PRs: A = new Home, B = new setup wizard, C = new concepts (spec + ADRs). Proposed, not yet approved by the owner. Recommendation only, not settled.
- No Whisper small/medium picker: ADR-0025 (one engine, Parakeet) stands. But ADR-0024 says only engines ship in the app and **weights are downloaded** — the Parakeet v3 checkpoint (~670 MB, 4 files) must be downloaded, so the design's Transcript step with a background-download progress bar IS valid, with a single Parakeet row instead of three options. (An earlier version of this handoff wrongly said the checkpoint ships inside the app.)
- Durable artifacts in English, chat in Spanish; subagents run on Sonnet for execution, and the model is named before each dispatch. Settled (owner's standing rules).

## Open

1. Setup steps — proposed 6–7: Welcome → Permissions → Audio → Transcript (one Parakeet row, "Always on this Mac", download starts here and continues in the background) → Answers → First profile (optional) → Done. Privacy step dropped until retention exists. Transcript could fold into Answers to save a step, but it needs room for the progress bar. Default: keep Transcript as its own step (7 steps).

- Dependency for PR B: the in-app Parakeet download is PR #90 (`feat/parakeet-in-app-download`, merged with main, plus a 30 s stall watchdog in the shared downloader). It must be merged before PR B's Transcript step.

2. Accessibility permission — macOS global shortcuts do not need it; default: omit.
3. "Left open · last call" — proposed: the profile's checklist items not checked in its last session; checking them adds them to this call's checklist. Unverified: whether checklist status is persisted per session. Default: that definition, in PR C.
4. Profile tag (Sales/Interview/1:1) — default: optional free-text `tag:` frontmatter field, shown as a chip.
5. "Call 5 in Acme renewal" — default: count of sessions with that `profileSlug` + 1, derived from History; no separate thread concept.
6. Retention ("keep 90 days") — new auto-delete feature; default: out of scope until the owner asks.
7. Which model writes PR C's spec/ADRs (Opus 5, Fable or astra-gpt-6) — no default; must ask.

- The agent's interpretation of "los settings no estén cada vez que abrimos la app" = Home's 7 setting controls move to Settings/defaults (onboarding already shows only once via `hasCompletedOnboarding`). Marked as an assumption to the owner; not confirmed.

## State

- Branch `wip/onboarding-home-profiles`, PR: see the draft PR for this branch
- Committed: nothing beyond `main` at 3d4fdb4 (PR #88 merged) except this checkpoint
- Uncommitted at park time: nothing; this checkpoint adds `.session/HANDOFF.md` and the 10 design screenshots in `.session/design/`

## For the agent

- Original request, verbatim: "ahora estamos refactorizando para que los settings no esten cada vez que abrimos la app [Image] tambien quiero hacer una pagina de onboarding para la primera vez que se usa [Images] son varios pasos que me gustaria que no sean muchos pero para iniciar hagamos eso [Images] tambien la parte de profiles [Images] necesito que agreguemos todo eso"
- Design screenshots (`.session/design/`): 01 Home with 3 profile cards + Quick call and the "Yui will bring" panel (Left open / Checklist / Notes) + footer defaults and "Start call ⌘↵"; 02–07 setup wizard (sidebar of 8 steps: Welcome, Permissions, Audio, Transcript, Answers, Privacy, First profile (optional), Done; footer "About two minutes. Everything is saved to Settings."); 08 Home with no profiles (Quick call + New profile cards, "Create your first profile"); 09 Home with one profile; 10 Home with many profiles (past three cards → searchable list, most recent first). Sidebar footer "DEFAULTS": "Transcript on this Mac" (green), "Answers in cloud · 2.5 Pro" (yellow). "3e Run setup again: from Settings — prefilled, with Keep as is and Cancel."
- Today's code (mapped this session): first-run gate `apps/desktop/src/renderer/src/app/app.tsx:23-36` (`hasCompletedOnboarding`); current 4-step onboarding `features/onboarding/onboarding-flow.tsx` (welcome→microphone→screen→done); page routing via `useState` in `features/base/base-app.tsx:38`; sidebar `features/base/sidebar.tsx`; Home `features/home/home-page.tsx` (4 setting rows + Capture card + Resume column); settings `src/shared/types/settings.ts` (ADR-0018, main owns `settings.json`); Gemini key via `safeStorage` in `src/main/ai/credentials-store.ts`; permissions mic+screen only (`src/main/permissions/`); profiles `src/shared/types/profiles.ts` (`profile.md` frontmatter name/confidential/model, `checklist.md`, note `*.md`); checklist live row `features/thread/checklist-notice.tsx`; sessions carry `profileSlug` (`src/shared/types/session.ts:59`); recap is free text (`src/shared/types/recap.ts`), no structured open items; no retention, no accessibility, no profile tag, no per-profile call count.
- Check command: `bun run verify` (repo root) — result at park time: exit 0, 8/8 turbo tasks (all cached; lint, format, package build, check-types).
- Conventions to keep: read `docs/progress.md` before touching `apps/desktop`; do not leave the main checkout on a stale branch (it runs the live app) — use a worktree per subagent and remove it after pushing; check `gh pr view --json mergeable` before calling a PR ready; follow `cs-design` (Step 6) after the owner answers.
