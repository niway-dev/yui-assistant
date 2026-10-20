# ADR 0033 — An Ask has exactly one terminal event, sent by main after the record is written

- **Status:** accepted; implemented (answer-stream reliability PRs, see [`docs/progress.md`](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#answer-stream-reliability-pr-3-main-terminal-discipline-2026-10-13)).
  Not verified live. The "On `origin/main`" description in Context is the pre-change state (337c062).
- **Date:** 2026-10-13
- **Spec:** `docs/specs/2026-10-13-answer-stream-reliability.md` (items D5, D6, D7).
- **Amends:** the order in `ask-session.ts`'s four-step flow (step 2 streams, then
  step 3 persists): the terminal `done` moves after step 3.

## Context

Main streams an Ask as `ask:chunk` events and writes the durable `ask` event
separately. On `origin/main`:

- `ask-session.ts:414` yields `done` to the IPC layer, and only then
  (`:440-497`) writes the evidence snapshot and appends the `ask` event. A cancel
  or session close that lands in between makes `:440`'s `!signal.aborted` check
  skip the write. `outcomeFor(done)` is `null`, so `ask.ipc.ts` writes no outcome
  row either: the answer the person saw has no record at all.
- When that append throws, `ask.ipc.ts:225-238` broadcasts a second terminal, an
  `error`, for the same `askId`. `use-ask.ts:146-153` has no terminal guard, so the
  composer flips from `done` to `error`, and the outcome row (`phase: "save"`)
  replaces the answer on screen.
- If the success append succeeds but the `thread:event-appended` broadcast in the
  wrapping `eventLog` throws, the same `catch` writes an outcome row too: two
  `ask` events for one `askId`.
- `broadcastChunk` (`ask.ipc.ts:173-177`) calls `webContents.send` with no guard.
  If it throws inside the `catch` at `:237`, the rejection escapes
  `runAndBroadcast`, which nobody awaits (`:280`): an unhandled rejection, and no
  outcome row.

Mature streaming protocols make the end of a run a single, final event: AG-UI (the
protocol `@tanstack/ai` speaks) ends a run with exactly one `RUN_FINISHED` or
`RUN_ERROR`; OpenAI's Responses stream ends with one of `response.completed`,
`response.incomplete` or `response.failed`.

## Decision

1. **One terminal per `askId`, enforced in main.** `runAndBroadcast` latches the
   first terminal it broadcasts (`done`, `error`, `refused`, `cancelled`) and
   drops, with a `warn` log, anything after it. The renderer keeps its own guard
   as a second line, not as the fix.
2. **The terminal is sent after the record is written.** `runAsk` writes the
   evidence snapshot and appends the `ask` event (completed, or interrupted per
   ADR-0032) before it yields the terminal. If the write fails, the terminal is an
   `error` with phase `save`, and there is never a `done` first.
3. **Once the provider has finished, a user cancel no longer discards it.** After
   the provider's `done`, the run is past the point of cancelling: a user abort
   is ignored for persistence. A session-close abort still prevents a write into
   a different session (see 5).
4. **Exactly one `ask` row per `askId`.** The success append and the outcome
   append are mutually exclusive, decided in one place.
5. **Writes are bound to the Ask's own session.** The log handle an Ask writes
   through is resolved once, when the Ask starts, not at write time
   (`session-manager.ts:521-536` re-resolves `this.current` on every call today).
6. **Broadcasting never throws.** Each `webContents.send` skips a destroyed
   window and is wrapped so one window's failure cannot end the run.

## Alternatives rejected

- **Keep `done` before persistence and add a later `saved` event.** Two events the
  renderer must reconcile, and a window where the screen claims success the disk
  does not have. The text is already on screen from the deltas, so holding `done`
  for the few milliseconds of a local file append costs the person nothing
  visible.
- **Fix it in the renderer only (a terminal guard in `use-ask.ts`).** Hides the
  second terminal but leaves the duplicate rows, the lost answer and the
  unhandled rejection in main.
- **Make the whole write path uncancellable.** It would also write into whatever
  session is current after a close, which is the wrong session.

## Consequences

- `ask-session.ts`'s generator becomes "stream deltas, finish provider, persist,
  then yield one terminal"; `ask.ipc.ts` no longer infers phase `save` from an
  exception.
- `thread:event-appended` for the row reaches the renderer before the `ask:chunk`
  terminal. `panel.tsx`'s pending-row match by `askId` already handles either
  order. Electron delivering the two channels in send order to one
  `webContents` is plausible but not verified here; the design does not rely on it.
- `abortAll()` becomes awaitable so session close can wait, bounded, for in-flight
  Asks to write their rows before the session's log goes away.

## Non-goals

- Retrying a failed save.
- Changing Explain's or Recap's persistence order (Explain follows the same rule
  where it shares code; Recap already yields one terminal).
- Changing the IPC channel layout.

## Reopen when

- A persistence step becomes slow enough (a remote store, encryption) that holding
  the terminal is visible to the person.
- The renderer needs to act on "provider finished" before "saved" for a feature
  of its own.
