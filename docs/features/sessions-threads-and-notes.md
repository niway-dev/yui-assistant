---
title: Sessions, threads and notes
description: Session storage and replay, profiles and threads, digests, call recaps, session parts, solo sessions and app-wide scripts.
lastVerified: 2026-12-30
paths:
  - apps/desktop/src/main/session
  - apps/desktop/src/main/call-recap
  - apps/desktop/src/main/call-audio
  - apps/desktop/src/main/ipc/meetings.ipc.ts
  - apps/desktop/src/main/ipc/profiles.ipc.ts
  - apps/desktop/src/main/ipc/scripts.ipc.ts
  - packages/overlay-core/src/session-store.ts
  - packages/overlay-core/src/session-context.ts
  - packages/overlay-core/src/event-log.ts
  - packages/overlay-core/src/meetings.ts
  - packages/overlay-core/src/profile.ts
  - packages/overlay-core/src/digest.ts
  - packages/overlay-core/src/scripts.ts
  - packages/overlay-core/src/call-recap.ts
  - apps/desktop/src/shared/types/call-parts.ts
  - apps/desktop/src/renderer/src/features/history
  - apps/desktop/src/renderer/src/features/scripts
  - apps/desktop/src/renderer/src/features/replay
---

## What it does

Every call is a self-contained session folder: an immutable event log, derived transcript, digest,
optional call recap/audio, and transcript corrections. Profiles hold reusable instructions,
reference notes and checklist history; threads group calls by subject; scripts are app-wide
Markdown documents the person reads but the model never sees. Calls can be solo, resumed in parts,
replayed and recapped later.

## How it works

- **On disk, no database.** `<userData>/sessions/<id>/` has `session.json`, append-only
  `events.jsonl`, derived `transcript.md`, `digest.md`, screenshots/evidence, `review.json`,
  optional `recaps/v<N>.json` and `audio/part-N/`. Writes use `atomic-file.ts` (temp+rename,
  revision-checked); IDs cross IPC as validated slugs/filenames, never paths. A torn final JSONL
  line from a crash is discarded on read.
- **Profiles.** `<userData>/profiles/<slug>/` has `profile.md` (name, `confidential`, optional
  `model`/`icon`/`audioSaving`, instructions body), `checklist.md`, `history.md` (digest entries
  trimmed to the last 20) and `context/*.md` reference material. The slug derives once from the name
  and never changes.
- **Threads.** Code calls them meetings (`<userData>/meetings/<slug>/meeting.md`), UI says Thread. A
  thread is a name plus `meetingSlug` on each session; deleting it unassigns calls and never deletes
  a session. No memory, notes or style documents exist on `main` yet.
- **Sessions and parts.** `session:start` snapshots settings. `SessionSettings.kind` is `"call"`
  (default when absent) or `"solo"`; solo forces `audioMode: "microphone"`, swaps Assist's
  instruction to answer the person's own last words ("Help me"), and is independent of profile.
  `session:continue` reopens a call in the same folder with a new `parts[]` entry and a `part`
  event. Home suggests continuation for 2 h, History offers up to 24 h, max 10 parts and 8 h audio;
  a part auto-closes after 8 h or a >30 min sleep. Close regenerates `transcript.md` across parts
  and restarts digest/recap.
- **Digest.** Closing marks the digest `pending` before any model call. `runSessionDigest` resolves
  against the session's own recorded answers and confidential mark, retries at most 3 times, refunds
  an attempt cancelled by quit (not deadline), settles a crashed at-cap attempt as failed, and writes
  `digest.md` plus a trimmed entry in profile `history.md`. History exposes Retry / Retry-all;
  `refused` is terminal.
- **Replay and recap.** `review.json` stores per-segment flags/edits without rewriting
  `events.jsonl`, and `speakers.json` stores speaker names, merges, per-row reassignments and Stage B
  status (rename, merge, reassign and Re-detect live on the replay page; owned by the speaker
  diarization feature doc). The replay page seeks audio/transcript by `sessionMs` and plays two
  Opus tracks in sync. After the digest closes, the recap runner writes structured `recaps/v<N>.json` citing
  numbered segments (`segmentKeys`) and asks (`markerKeys`), using the same reasoned engine, 3
  attempts and the confidential gate.
- **Scripts.** `<userData>/scripts/<title>.md` is app-wide, atomic/revisioned, ordered by
  `.recent.json`. The Script tab reads only scripts with New/Edit/Delete; a Scripts screen mirrors
  them. Import-boundary tests fail if a non-scripts module reaches the scripts store. Profile
  `context/*.md` remains the material the model may read.

## Decisions

- **Files are the source of truth; no database, append-only event log, derived transcript.** _Why:_
  sessions stay human-readable and editable, and a crash costs at most the tail line. _Rejected:_
  SQLite/JSON databases or rewriting the log on edits. _Reopen when:_ directory listings outgrow
  scale or a native port needs another store (migrate by design, never silently).
- **Start clean; never import old-app data automatically.** _Why:_ the prior app's layouts are out
  of bounds under the clean-room policy and two schemas would confuse readers. _Rejected:_ an
  importer for the old config directory. _Reopen when:_ a concrete approved migration tool is
  requested and reviewed against the clean-room policy.
- **Threads group calls only on current main; thread memory/notes/styles are not built.** _Why:_
  grouping gives history structure without pretending unrelated calls share facts. _Rejected:_
  treating a shared profile/thread name as memory or building an unapproved migration. _Reopen
  when:_ the thread memory and personal-notes design ships with review/assignment rules.
- **A digest resolves against its own session; cancelled attempts are refunded only on quit.**
  _Why:_ a summary must never use another live session's settings, quitting is not a model failure,
  and a broken session must not retry forever. _Rejected:_ resolving from live/global defaults or
  spending an attempt on shutdown. _Reopen when:_ digests deliberately run on another model or a
  dedicated retry policy replaces the cap.
- **Solo is a session kind, never a profile.** _Why:_ any profile can run alone, and mic-only
  capture also happens in real calls, so inferring solo would guess whom Assist answers. _Rejected:_
  a solo profile, a second "Help me" action, or adaptive Assist in every call. _Reopen when:_ real
  transcripts prove adaptive Assist safe.
- **A call continues in parts inside one folder, within explicit limits.** _Why:_ continuity keeps
  one call as one record while limits prevent unrelated conversations or unbounded audio joining.
  _Rejected:_ separate folders per resume, or unlimited continuation. _Reopen when:_ usage shows
  the 2 h/24 h/10-part/8 h values cut off real calls or let unrelated ones join.
- **Transcript corrections are a sidecar; recaps are versioned structured evidence beside the
  digest.** _Why:_ raw events stay immutable, edits stay auditable, and numbered segment keys
  survive later parts while letting replay seek exactly. _Rejected:_ rewriting events, overwriting
  a recap, or replacing the digest with unstructured highlights. _Reopen when:_ a model reliably
  returns source spans, or recap and digest should be one call.
- **Scripts are app-wide Markdown files the model never reads.** _Why:_ a script is text to deliver,
  while reference material is what Yui reads; separating them keeps scripts out of prompts and lets
  one script serve any profile or none. _Rejected:_ per-profile scripts, plain `.txt`, or reading
  profile notes as the script. _Reopen when:_ a default script per profile, profile export of
  scripts, voice-following, or on-demand model access is designed.

## Gotchas

- Do not look for `memory.md`, `prepare.md`, `notes.md`, `styles/` or review-suggestion files in desktop main today; those from the thread-memory design are not implemented. Profile `history.md` is still appended by `runSessionDigest` (trimmed to 20 entries).
- `transcript.md` is derived and never a decision source; `review.json` edits do not mutate `events.jsonl` or `transcript.md`. Rebuild the transcript from the log when needed.
- A cancel by quit refunds the digest attempt; a timeout does not. A `pending` digest at the attempt cap with nothing running becomes `failed` on launch so Retry appears. `refused` is not retryable.
- A confidential profile marks the session; removing `confidential` later does not un-mark recorded sessions. The digest gate reads either mark.
- Only `ipc/scripts.ipc.ts` may import the scripts store and only `index.ts` registers its handler; never import scripts into prompts or context preparation.
- Session part indices are 0-based; call-audio folders are `part-1`, `part-2`, … (1-based). Continued calls keep their original kind and frozen settings.
- Call replay, call audio, parts, recaps and solo sessions are implemented but not verified live in a packaged build or a real call; treat hardware/live checks as pending evidence.
