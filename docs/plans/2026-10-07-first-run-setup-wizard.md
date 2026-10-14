# First-run setup wizard (NIW2-81) — plan

Linear: [NIW2-81](https://linear.app/niway/issue/NIW2-81). Spec:
`docs/specs/2026-09-04-guided-transcription-setup-roadmap.md` (origin/main
`824584d942a4d14489652c0681a3406d2888765e`), `docs/execution-plan.md` §Phase 11
("Guided transcription setup"), `docs/specs/2026-09-21-local-usability-roadmap.md` §3,
and PR #89's handoff ("PR B: new setup wizard"). ADR-0025 (Parakeet only) makes
the spec's Whisper candidate table obsolete: the Transcript step has one row.

## Scope of this PR

Replace the 4-step permission onboarding (`welcome → microphone → screen → done`)
with a guided setup wizard:

1. **Welcome** — what the setup covers; "About two minutes. Everything is saved
   to Settings."
2. **Permissions** — microphone and screen/system audio on one step, each with
   the real OS status (same check/request/refocus behaviour as today).
3. **Audio** — which channels to capture by default (`audioMode`).
4. **Transcript** — one row: on this Mac, Parakeet, size, disk state, a Download
   button with live progress. The download runs in main, so it continues when the
   person moves on or closes the wizard.
5. **Answers** — "On this Mac" vs "Cloud (your Gemini key)", one benefit and one
   limitation each, plus the confidential-profile rule.
6. **Done** — review of three separate things: preferences (draft until saved),
   transcription model state (on disk / downloading / not downloaded), answers
   destination readiness (key saved or not). Primary action "Save as my default".

Reopenable from Settings ("Run setup again"), prefilled from the saved defaults;
on a replay the escape hatch reads "Cancel" and discards the draft.

## Decisions

- **Preferences are a draft until "Save as my default"**: one `settings:update`
  patch on Done. Downloading is a separate, explicit action on the Transcript
  step; engine readiness is read from `transcription.engines()`, never inferred
  from a saved preference.
- **New `setupVersion` setting** (`0` = never completed the guided setup;
  `CURRENT_SETUP_VERSION = 1`). Missing/invalid on disk → `0`, so an existing
  user who only finished the old permission onboarding is _not_ marked as set
  up. `hasCompletedOnboarding` keeps its one job: whether the wizard opens by
  itself on launch.
- **Skip on first run** sets `hasCompletedOnboarding` only (stops the automatic
  display); `setupVersion` stays `0`, and Settings says the setup is unfinished.
- **"This meeting only" vs "Save as my default"**: the wizard only ever writes
  defaults and says so; Home's per-session override is untouched.

## Deferred (listed in the PR as Not verified / Open questions)

- First profile (optional) step.
- Local answers tier recommendation from machine RAM.
- Whether existing users (setupVersion 0, onboarding done) should see the wizard
  automatically once — default: no, Settings shows "Not finished" + "Run setup".

## Tests

- `settings-store.test.ts`: `setupVersion` default, sanitize, migration of an
  old file with `hasCompletedOnboarding: true` → `setupVersion: 0`.
- `settings-validation.test.ts`: patch validator for `setupVersion`.
- `setup-wizard.test.tsx`: steps order, permissions behaviour kept, draft not
  saved before Done, Save writes one patch with `setupVersion`, Download does not
  save, Skip vs Cancel semantics, Done states readiness from engines.
- `settings-page.test.tsx` / `app.test.tsx`: Run setup again, unfinished status.
