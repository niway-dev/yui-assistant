# ADR 0036 — The engine child is supervised and restarted inside the session's run

- **Status:** accepted (2026-10-13). Implemented on `main` by #118
  (generations, backoff, intensity limit, per-decode deadline, retry, orphan
  reaping), on top of the readiness and logging fixes of #107. The
  2026-10-13 review follow-up (`fix/transcription-review-findings`) hands back
  a segment whose decode failed because the child died, even when the socket
  error reaches main before the exit. Not yet verified live: engine kill,
  wedge (`kill -STOP`), crash loop and orphan reaping (spec §6).
- **Date:** 2026-10-13
- **Spec:** `docs/specs/2026-10-13-transcription-reliability.md` §4.2.
- **Relates to:** ADR-0017 / ADR-0025 (the `TranscriptionEngine` seam, kept),
  the 2026-09-04 live transcription pipeline spec §4 (process lifecycle) and
  §6 (one run per session).

## Context

`TranscriptionService` owns one run per session, and at `337c062` a run owns
exactly one child. Any child death after readiness, three consecutive decode
failures, or a throw while preparing calls `fail()`
(`transcription-service.ts:260-276`), which invalidates the run for good:

- the queue and the in-flight segment are dropped;
- `currentRunId()` becomes `null`, so an Ask reads the transcript as complete;
- the renderer keeps submitting under the retired run id and is refused;
- nothing restarts the run, not even a model download finishing.

A decode has no deadline (`sherpa-transcription.ts:104-138`), so a server that
accepts a connection and never answers freezes the pump with `status: ready`.
A malformed payload kills this server rather than returning an error
(`sherpa-process.ts:23-25`), so a retry policy must not turn one bad segment
into a crash loop.

## Decision

1. **A run is the session's; a child is a generation inside it.** A child
   exit after readiness, or a wedge, keeps the run id, the sequences, the
   settle barrier's `outstanding` set, the queue and the capture binding. The
   health state becomes `recovering` (ADR-0035).
2. **The in-flight segment is retried once** on the next generation; failing
   again it is dropped and recorded as a gap (ADR-0037).
3. **Restart with backoff, bounded by intensity**: 1 s, 5 s, 15 s; more than
   3 restarts in 5 minutes → `down` with a Retry action. Submissions are
   accepted while recovering.
4. **Every decode has a deadline**: `4 s + 0.5 × audio seconds`, capped at
   10 s. A timeout is a failure; two consecutive timeouts mean the child is
   wedged, and it is killed and restarted.
5. **Retry is an operation, not a new session**: `transcription:retry` and a
   finished model download start a new generation in the same run.
6. **`fail()` is for terminal causes only**: session stop, an unimplemented
   mode, the supervisor giving up.

## Alternatives rejected

- **A new run per restart**, with capture re-binding to the new id. Sequences
  restart, a pending Ask's barrier is cancelled by the old run's invalidation,
  and queued audio is lost on every restart.
- **No automatic restart; `down` plus a Retry button.** Correct but slow: a
  person in an interview does not look at the widget for minutes, and the
  crashes observed so far were transient.
- **A warm standby child.** Another ~1.2 GB resident for a rare event.
- **Unbounded immediate restarts.** A ~8 s model load per attempt and a
  poison segment make that a loop that burns CPU and hides the cause.

## Consequences

- The run's invariants — `stop()` reaps one handle, `prepare`'s invalidation
  branch owns a child that is not ready yet — must hold per generation. Those
  races get dedicated tests.
- Audio captured during a restart is transcribed late rather than lost, up to
  the queue bound (20 segments).
- Restart intensity and deadline numbers are starting points, not
  measurements; every restart and timeout is logged so they can be tuned.

## Non-goals

- Recovering a session after the app itself crashes.
- Failing over to another engine or to cloud transcription.
- Parallel decoding.

## Reopen when

- Restarts are frequent in real sessions (the intensity limit is hit), which
  means the cause needs fixing rather than supervising.
- The engine moves in-process or gains its own health endpoint, which would
  change what "wedged" means.
- A second engine returns behind `TranscriptionEngine`, raising failover.
