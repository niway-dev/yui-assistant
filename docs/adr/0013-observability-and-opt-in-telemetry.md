# ADR-0013 — Structured local logging, and telemetry that is off until asked for

**Date:** 2026-09-12
**Status:** accepted (block A implemented; block B pending — see Consequences)

## Context

An **Analyze screen** run on 2026-09-11 never finished. The composer showed a
loading state indefinitely; the session folder holds the screenshot and no
`ask` event; the post-session digest completed against Gemini two minutes later,
so neither the API key nor the network was at fault.

Reading the code explained why the failure was unbounded and why it was
undiagnosable:

- `ask-session.ts` never passed its `AbortSignal` to `sendToProvider`, so
  nothing could cancel an in-flight request — session close included. The
  defect dates to Phase 8 (`62f251e`).
- No timeout existed anywhere in the provider path.
- The composer offered no cancel while streaming.
- The whole `src/main/ai` tree held one `console.warn`, and a packaged app has
  no visible stdout.
- `usageMetadata` was never read, so no spend was recorded anywhere.

This product records live conversations and screenshots displays. Any answer to
"add logging and analytics" has to start from that, not from the convenience of
the person debugging it.

## Decision

**1. One structured log function, local file first.** `log(level, event,
fields)` and `logError(fn, error, fields)` write newline-delimited JSON to
`<userData>/logs/desktop-<date>.jsonl`, following the hub's structured-logging
convention and its `fn` naming. The renderer forwards over IPC so one process
owns one file. The file is the artifact a person hands to a developer.

**2. Logs carry structure, never content, by allowlist.** A string field is
kept verbatim only when its key belongs to the structural vocabulary this app
logs; every other string is reduced to its length before any sink sees the
record. The first draft of this decision used a denylist of content-ish key
names and truncated the rest, and a review proved that leaks 200 verbatim
characters of a conversation under any field name the list had not
anticipated. A denylist of content words cannot be completed, so the default
denies. The single exception is an error's `message` and `stack`, which stay
free text because an error without text cannot be debugged; both are scrubbed
and hard-capped, and that residual risk is named in the spec rather than left
implied.

**3. Telemetry is opt-in and defaults to off.** PostHog is constructed only
when a project key was baked at build time, the person enabled
`telemetryEnabled`, the record is a warning or error or an explicitly
allowlisted event, and no confidential-profile session is active.

**3a. Telemetry carries structure, never free text.** The one exception decision
2 allows — an error's message and stack staying free text — rests on the log
file never leaving the machine unless the person sends it. A telemetry sink
sends automatically, so that premise fails and the exception does not extend to
it. Telemetry drops the error message, keeps the error's name and origin, and
reduces the stack to frame lines with every path collapsed to its basename.

**3b. The client neither queues nor retries.** `posthog-node` batches and
retries by default, and can discard neither a pending batch nor an in-flight
retry, so either would keep sending after consent is withdrawn. Both are turned
off.

**4. Telemetry runs in the main process only, with `posthog-node`.** This
deviates from the hub's renderer-primary pattern deliberately. The product
needs no feature flags, which is that pattern's main reason to live in the
renderer; three windows would otherwise hold three SDK instances; and session
replay and DOM autocapture become impossible rather than merely disabled,
because the SDK offering them is never loaded. In an app that screenshots the
user's display, "cannot" is worth more than "configured not to".

**5. Failures are bounded, not eternal.** The abort signal reaches the
provider; a first-chunk deadline and an overall deadline both abort and
surface an honest error; `runAsk` guarantees exactly one terminal event even
when a provider stream ends without one; and the person can cancel from the
composer.

## Alternatives rejected

- **`posthog-js` in the renderer, per the hub.** Rejected for this product for
  the reasons in decision 4. Revisit if feature flags become a real need.
- **Telemetry on by default with an opt-out.** The industry default, and the
  hub's own pending item. Rejected: the first run of this app happens before
  anyone has read a settings screen, and by then it may already have listened
  to a call.
- **Sending logs automatically to the cloud for support.** Rejected. The person
  attaches a file they can read first.
- **Sampling.** Rejected as premature: the volume is a handful of records per
  ask, not per frame.
- **A retry around a hung provider call.** Rejected as the wrong shape: a
  request that stalls should end and say so, not be issued twice. There is no
  retry loop anywhere in the provider path and this ADR does not add one.
- **Fixing the hang alone, without instrumentation.** Rejected: the specific
  cause of the 2026-09-11 stall is unknowable precisely because nothing logged
  it, and that would repeat.

## Consequences

- The app gains its first outbound network destination that is not a model
  provider. It stays dormant unless a build ships a key and the person opts in.
- `AppSettings` gains `telemetryEnabled` (default `false`) and a `deviceId`
  UUID identifying an installation, never a person.
- `ProviderStreamEvent`'s `done` gains an optional `usage`, so token counts
  finally reach a log. Optional, so no existing producer breaks.
- Two new deadlines mean a slow-but-working provider can now be cut off. The
  values (20 s to first chunk, 120 s overall) are first estimates and belong to
  the measurement follow-up, not to folklore.
- A `profileSlug` appears in local logs because every question about a bad
  answer starts with which profile. It is excluded from telemetry events.

## Non-goals

Feature flags, session replay, crash minidumps, remote log upload, dashboards,
and per-event sampling.

## What would reopen this

- A need for remote feature flags, which would justify revisiting decision 4.
- Evidence that the deadlines cut off legitimately slow answers, which changes
  the numbers but not the shape.
- A support workflow where asking a person to attach a file proves unworkable,
  which would reopen decision 3 — with consent, never without it.
