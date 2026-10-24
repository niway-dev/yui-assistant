# ADR 0082 — Call recap: a structured artifact with evidence, beside the digest

- **Status:** accepted (2026-10-24, owner spec). Implementation on branch
  `feat/desktop-call-replay-phase3`; not verified live.
- **Date:** 2026-10-24
- **Relates to:** [spec](../specs/2026-10-24-call-audio-replay-and-recaps.md) (decision D7,
  "Recaps", phase 3), [ADR 0019](0019-a-digest-resolves-against-its-own-session.md) (the digest
  resolves against its own session; the attempt refund), [ADR 0081](0081-call-audio-two-opus-tracks-opt-in-local.md)
  (call audio: the replay the chips seek in), [ADR 0073](0073-no-native-popups-in-the-renderer.md)
  (the version picker is in-DOM).

## Context

When a call closes, Yui writes a digest: 10 to 15 lines of Markdown, kept as the call's
`digest.md` and appended to the profile's `history.md`, where the next call on that profile reads
it. The digest is memory for the model. It is not built to be read later by a person checking
what was agreed: it cites nothing, so a reader cannot tell which part of the call a line came
from, and it cannot be regenerated without also appending a new entry to the profile's memory.

The spec (D7) asks for a recap that a person reads after the call: a summary, the decisions,
open items, action items, the questions asked to Yui and the checklist's state, each point
linked to the exact second of the call it is based on, and regenerable after correcting the
transcript. A call is a session folder; segments are `speech` events in `events.jsonl` with no
id of their own (`speechSegmentKey` is `<t>:<speaker>`); there is no database.

## Decision

**When a call closes, Yui also writes a structured recap: a JSON file per version, every point
citing transcript segments by number, generated after the digest with the same engine.**

1. **A new artifact beside the digest.** The digest keeps feeding `history.md` unchanged. The
   recap is what the call page shows first; the digest's Summary stays below it, collapsed.
2. **One file per version.** `sessions/<id>/recaps/v<N>.json`, written atomically and never
   overwritten: `{ version, createdAt, engine: { tier, vendor, modelId }, coversParts,
segmentKeys, markerKeys, body }`. `body` is the spec's schema (`summary`, `decisions`,
   `open_items`, `action_items`, `questions_asked_to_yui`, `checklist`) or `{ unstructured }`.
   The state lives on `session.json` as `recap: { latestVersion, status, attempts, lastError?,
completedAt? }`; absent on older sessions means `not-started`.
3. **Evidence is a number into the recap's own key list.** The model sees each line as
   `[n] ME: text`; `n` is 1-based into `segmentKeys`, and `segmentKeys[n - 1]` is the segment's
   `speechSegmentKey`. Evidence therefore resolves to a segment and a time even after a later
   part appends events, and the numbers the model handles stay small. Ids outside
   `1..segmentKeys.length` are dropped and logged (`recap.evidence-dropped`); the point stays,
   without a chip. Questions use `[Qn]` into `markerKeys` (the ask event's `t`).
4. **Model input.** Speech in time order, echo-flagged turns left out, `review.json` edits
   applied; the session's `checklist.json` at close, the profile's notes (capped), and the
   session's asks as "what the person needed to know".
5. **Pipeline by size.** Up to about 4k tokens (characters / 4), one call. Above that,
   map-reduce: 15 min windows overlapping by 2 min, a partial recap per window keeping the ids,
   then one reduce; above 4 h the reduce runs per hour, then globally. A local model caps the
   single call and each window at about 3k tokens.
6. **JSON, validated.** Every step asks for JSON only and validates it with Zod; an invalid reply
   is retried once with the validation error appended; a final reply still invalid is kept as
   `{ unstructured: text }`.
7. **Same engine and the same edges as the digest.** Resolved like the digest (the session's own
   recorded `answers`, the profile's model, the confidential gate), effort `medium`, the digest's
   deadlines per model call. Three automatic attempts; `refused` for a confidential profile with
   no local model; a cancel because the app quit refunds the attempt. Marked `pending` at close,
   run right after the digest on the same detached runner, one recap at a time, single flight per
   call; resumed at launch and when History opens (`call-recap:ensure`). "Regenerate" writes a new
   version with the current effective engine.

## Alternatives rejected

1. **Replace the digest with the recap.** One model call instead of two. Rejected for now: the
   digest's Markdown is what `history.md` and the next call's prompt are built on, and a JSON
   recap with segment ids is the wrong shape for that prompt. Changing what the profile remembers
   is its own decision.
2. **Free text without ids.** Simpler for the model, nothing to validate. Rejected: the point of
   the recap is the jump from a sentence to the second it was said; without ids there is nothing
   to seek to, and a wrong citation cannot be detected.
3. **SQLite (the spec's `recaps` table).** Rejected: the repository has no database, and a recap
   belongs inside the session folder so a call stays one unit to inspect and delete.
4. **One recap per part.** Each part's recap would be shorter. Rejected: the spec's recap covers
   the whole call; reading three partial recaps of one conversation is what the recap is meant to
   spare. `coversParts` records which parts a version covers.
5. **Global segment ids written into the event log.** Rejected: `events.jsonl` is append-only
   and never rewritten; the per-recap key list gives the same stability without touching it.

## Consequences

- Two model calls when a call closes (digest, then recap), more for a long call (one per window
  plus the reduces). On Cloud or a vendor key that is more text sent; on a local model it is
  more time in the background, shown as "Generating…".
- A recap runs after the digest of the same call; a digest retry is not blocked by it.
- Recaps of different calls never run at once, so a local model is not loaded for two.
- Every version stays on disk until the call is deleted; deleting a call removes `recaps/`.
- A recap file is plain JSON: a torn or hand-edited file reads as missing and the next version
  skips past its number.
- Not verified live: real model output against the schema, how often a local model needs the
  retry or falls back to unstructured, evidence quality, and the spec's acceptance criterion
  (a 1 h call recapped in under 90 s on This Mac, every decision with a valid chip).

## Non-goals

- Unifying the digest and the recap, or feeding the recap to the next call's prompt.
- Diarization or participant names (the recap says "Speaker 1" when the transcript names nobody).
- Uploading audio: only text travels, and only to a remote engine the call already used.
- Recapping a call while it is still open, and the "End of each part" trigger (phase 4 adds parts
  and runs the same recap when each part closes).

## Reopen when

- The owner decides the profile's memory should be built from the recap instead of the digest
  (unify them, drop one model call at close), or
- a model reliably returns citations of its own (for example, structured output with source
  spans) that make the numbered key list unnecessary, or
- recaps prove too slow or costly at two-plus model calls per close, or
- the app adopts a database, which would move `recaps/` and the state off the session folder.
