# ADR 0035 — Transcription health is one state, owned by main, always visible

- **Status:** accepted (2026-10-13). Implemented on `main` by #115 (health
  model, widget, Thread line), fed by the capture reports of #122 and the
  supervisor states of #118. The 2026-10-13 review follow-up
  (`fix/transcription-review-findings`) made point 3 hold before the first
  capture report (`starting`, not `live`) and stopped the widget reading a
  `stopped` health as "Listening". Not yet verified live: none of the spec's
  §6 manual checklist has been run.
- **Date:** 2026-10-13
- **Spec:** `docs/specs/2026-10-13-transcription-reliability.md` §4.1, §4.5.
- **Relates to:** ADR-0027 (raw error logged, friendly text shown), the
  2026-09-04 live transcription pipeline spec §8 (the one status line).

## Context

At `337c062` the engine's state reaches the person through one line in the
Thread tab (`engine-status-line.tsx`, mounted only in `panel/thread-tab.tsx`).
The widget, which is what is on screen during a call, derives its status from
the Ask state, the queue size and the pause flag
(`widget/session-status.ts:28-40`) and never from the engine. So:

- after the engine fails (child crash, three failed decodes, missing model, an
  unimplemented mode), the widget keeps saying "Listening";
- while the engine is `ready`, a failed decode or a queue overflow sets
  `detail`, which the Thread line does not render (`:35-36`);
- `droppedCount` is broadcast and read by nobody;
- the Ask barrier reports a dead run as complete (`context-preparation.ts:34`);
- the capture side reports its errors, and main discards them.

Each surface sees part of the truth, and the one people look at sees none.

## Decision

1. **Main derives one `TranscriptionHealth`** — `starting`, `live`,
   `degraded`, `recovering`, `down`, `paused`, `stopped` — from the engine's
   state and the capture owner's reports, with a closed-set reason, an action,
   per-channel health, how much audio was lost and when the last speech was
   transcribed. The derivation is a pure function in `overlay-core`.
2. **Every surface reads that state**: the widget, the Thread line and the Ask
   preparation. None derives its own.
3. **"Listening" means live**: engine ready and frames arriving on every
   wanted channel. Nothing else may show that label.
4. **`down` outranks every other widget status**, including an Ask failure,
   and always carries one action (retry, download, permissions, settings).
5. **`degraded` decays**: 60 s with no further loss returns to `live`; the
   loss stays counted.
6. Text shown to a person comes from i18n keys keyed by reason, never from
   `detail`; the raw cause is logged first (ADR-0027).

## Alternatives rejected

- **Render the existing engine state in the widget.** The widget would need
  its own copies of the decay, channel rules and priority, and the Ask, which
  runs in main, would still not know a microphone was lost.
- **Renderer-owned health.** The renderer cannot see decode failures, restarts
  or the queue without main re-sending all of them; main already owns the run.
- **Toasts or notifications on failure.** Gone when the person looks back; the
  failures in question last minutes.

## Consequences

- Main trusts liveness reports from the capture owner. A missing report is
  itself a signal: older than 3 s marks the channels lost.
- `TranscriptionEngineState` grows a `health` field; the Thread line and the
  widget change wording; new `en`/`es` keys per reason.
- The Ask gets a health snapshot with its barrier result; what it does with
  it is `2026-10-13-answer-stream-reliability.md`'s decision.

## Non-goals

- Deciding Ask behaviour on an unhealthy transcript.
- A historical health timeline in the UI (gap events, ADR-0037, cover the
  durable record).
- Telemetry of health states (ADR-0013's opt-in telemetry is separate).

## Reopen when

- The widget shows non-`live` states often enough in real sessions that people
  ignore them (a sign the thresholds are wrong, not the principle).
- Capture moves into main or a utility process, making the renderer report
  unnecessary.
