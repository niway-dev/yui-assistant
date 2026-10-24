# ADR 0083 — A call continues in parts inside one session

- **Status:** accepted (2026-10-24, owner spec). Implementation on branch
  `feat/desktop-call-replay-phase4`; not verified live.
- **Date:** 2026-10-24
- **Relates to:** [spec](../specs/2026-10-24-call-audio-replay-and-recaps.md) (decision D6,
  "Sessions: pause, end and resume", phase 4), [ADR 0081](0081-call-audio-two-opus-tracks-opt-in-local.md)
  (one audio file per part), [ADR 0037](0037-lost-audio-is-a-transcript-gap.md) (a hole in the
  transcript is a `gap` event), [ADR 0066](0066-visible-in-screen-share-is-a-product-mode.md)
  (every start asks first while visible in screen share).

## Context

A call often stops before the conversation does: the line drops, or "we'll continue after
lunch". Today End is final. The next call on the same profile is a separate session with its own
transcript, summary and replay, so one conversation ends up split across two History rows, and
the second one's answers cannot read what was said in the first.

The repository has no database: a call is a session folder (`sessions/<id>/`) with
`session.json`, an append-only `events.jsonl`, a derived `transcript.md` and, when audio is saved,
`audio/part-1/` (ADR 0081). The audio manifest and its on-disk layout already allow more than one
part.

Continuing cannot be open-ended either. The summary, the History title and the replay timeline only
make sense when a call is one real conversation; continuity between different conversations is
already the profile's job (its `history.md` carries each call's summary into the next one).

## Decision

**A call continues as its next part inside the same session folder, within limits, and a part
also ends by itself.**

1. **One folder, several parts.** `session.json` gains `parts: [{ index, startedAt, endedAt,
endReason? }]`, written from the first resume on; absent means one part spanning
   `startedAt`..`endedAt` (`sessionParts`). The log gains `{ kind: "part", t, index }` where each
   later part begins, so every projection (the thread, `transcript.md`, the digest's transcript)
   shows a separator instead of reading the hours between parts as one stretch.
2. **Continue is `session:continue(sessionId)`.** Main sets `endedAt` back to `null`, appends an
   open part and the `part` event, and makes the call current with its own profile, its frozen
   settings, its checklist and its log, which is what Yui reads as context. It refuses, with a
   reason, when another call is running, when the call is still open, when its last end is more
   than 24 h ago, when it has 10 parts, or when its recorded audio reached 8 h. The constants live
   in `apps/desktop/src/shared/types/call-parts.ts`; they are initial values, not settings.
3. **Two doors.** Home suggests "Continue <profile>? Ended 14 min ago" beside Start for the last
   call that ended within 2 h. History's call page offers "Continue call" up to 24 h after the
   last end and "New call with this profile" after that, or when a limit is reached. Both ask the
   visible-in-share question a Start asks.
4. **Close covers the whole call.** Closing a resumed call stamps the open part, regenerates
   `transcript.md` from the whole log, and starts the digest over with a fresh attempt count, so
   the summary is rewritten over every part. A digest still running for the earlier part is
   stopped when the call continues.
5. **Auto-close.** The open part ends by itself when Yui quits, when the Mac slept more than
   30 min (one `gap` per captured channel with the new reason `mac-asleep`, over the time it was
   asleep), or when the part has been open 8 h. Each goes through the normal close, recording
   `endReason` (`quit`, `sleep`, `part-limit`; End records `ended`).
6. **Audio per part.** The recorder begins `audio/part-<n+1>/` for part `n`, stamped on the part's
   own clock (`t − part.startedAt`). The replay plays the recorded parts back to back on one
   concatenated timeline with a "Part 2 · resumed 13:40" separator; the time between parts is not
   played.

## Alternatives rejected

1. **A new session per part, linked by id.** Each part would stay a self-contained folder.
   Rejected: History, the digest, the replay and Ask context would all have to follow links to
   rebuild one call, and every existing reader of a session folder would see half a conversation.
2. **No limit on continuing.** Simplest rule. Rejected: a call stretched across days stops being
   one conversation, its summary blurs, and its audio grows without bound. The profile already
   carries context between separate calls.
3. **A separate "calls" table or index above sessions.** The spec's data model assumed one.
   Rejected: there is no database, and a second index would have to be kept in step with the
   folders. A call already is its session folder.

## Consequences

- A call's `startedAt` stays the first part's start; its length is the sum of its parts
  (`callDurationMs`), not `endedAt − startedAt`. History and the replay show that sum.
- The rail's timer counts the current part (`CurrentSession.partStartedAt`).
- Re-running the digest for a resumed call appends a second entry to the profile's `history.md`
  (the first part's summary is not removed). `digest.md` holds only the latest.
- Quitting now closes the running call durably; its digest is resumed on the next launch. A crash
  still leaves the call open, as before.
- The 8 h timer is a process timer; after a short sleep it is re-armed from the wall clock.
- Not verified live: continuing from Home and History in the running app, a recording that
  resumes into `part-2/`, playback across a part boundary, and the sleep and quit auto-close
  paths on a real Mac.

## Non-goals

- Merging two existing calls, or splitting one.
- Exposing the windows and limits in Settings.
- Rewriting earlier entries of the profile's `history.md` when a call is summarized again.
- Closing calls a crash left open at the next launch.

## Reopen when

- Usage shows the 2 h, 24 h, 10-part or 8 h values cut off real conversations (or let unrelated
  ones join), or
- calls move into a database where a separate parts table costs nothing to keep in step, or
- a native port needs parts to be separately addressable files outside the session folder.
