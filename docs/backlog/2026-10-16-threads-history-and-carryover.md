# Threads: grouped History and per-call actionables — research

**Date:** 2026-10-16. **Status:** research input for the threads build. Nothing
here is implemented except what "Phase A (UI)" below says shipped with the
branch `feat/threads-ui`. Builds on
`docs/specs/2026-10-16-meeting-threads-design.md` (proposed) and ADR-0042..0045.
Design source: Claude Design project "App 1 Home" (2026-10-16).

## Summary (one minute)

- **History can be grouped today by `profileSlug`**, treating each profile's
  calls as an implicit thread. Nothing on disk changes. Quick calls (the
  reserved `quick-call` slug) are "Not in a thread".
- **Per-call actionables do not reach any UI today.** The digest writes
  `## Agreements` / `## Open items` / … into the profile's `history.md`, with no
  session id in the heading and no copy in the session folder. Only Ask reads
  it. Home's "Left open" column, History's "Still open / Decided" cards and the
  one-line call summary all need a small backend step first.
- **The design and the spec disagree on what a profile is.** Decide this before
  the meetings backend is built (open question 1).

## Open questions for the owner

1. **Where do brief, notes, checklist and "answers run" live?** The design keeps
   them on the _profile_ and gives the profile a default _thread_; the spec
   moves them all to the thread and reduces the profile to a _style_
   (instructions only). Recommendation: keep the word "profile" as the spec's
   style plus prep material; the thread keeps only conversation memory
   (history, `memory.md`, carried items, calls). That amends ADR-0042 §1,
   ADR-0043 §1/§3 (its reopen condition, "a style needs data beyond
   instructions", is met) and ADR-0044 §1/§5.
2. **Can one thread receive calls from several profiles**, and one profile feed
   several threads, or is it one default thread per profile, overridable at
   Start? (The owner's example — a business analyst, profile "Sales", thread
   "Company A" — suggests the thread is the relationship and the profile is
   the posture.)
3. **Does confidentiality follow the thread or the profile** when they
   disagree? Safer: the thread, so a confidential relationship never gets a
   cloud call through another profile.
4. **Ticking a carried item in a call: does it close it, or queue a review
   suggestion?** The spec says both (§3.4 vs §6 / ADR-0045 §5).
5. **Unticking an item on Home:** "not this call" only (the design), or also a
   "drop for good" control?
6. **Moving a past call to another thread:** does its already-written summary
   move too, or stay where it was?

## Today (confirmed in code)

| Thing             | Where                                                                          | Notes                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Session record    | `packages/overlay-core/src/session-store.ts:54-74`                             | `sessionId`, `profileSlug`, `startedAt`, `endedAt`, `settings?`, `digest {status, attempts, lastError?, completedAt?}`                           |
| History list      | `session:list-history` → `listSessions` (`session-store.ts:301-321`)           | Reads every `session.json`; **no sessions index** (the spec mentions one but never defines it)                                                   |
| Digest prompt     | `packages/overlay-core/src/digest.ts:84-93`                                    | Four optional sections, 10-15 lines; no summary line, no bullet rule, no owner                                                                   |
| Digest output     | `digest.ts:289-295, 398-438`                                                   | Appended to `profiles/<slug>/history.md` as `## <ISO>`, trimmed to 20; heading has no session id; its time is the completion time, not `endedAt` |
| Session checklist | `main/checklist/session-checklist-store.ts`; `shared/types/checklist.ts:12-22` | Seeded from the profile's `checklist.md`; `source: "profile" \| "session"`; unknown sources are dropped by the sanitiser                         |
| Ask's checklist   | `main/ai/ask-session.ts:291-311`                                               | Reads the profile's `checklist.md`, not the session's list                                                                                       |
| Per-call facts    | `session-context.ts:45-106`                                                    | Asks (`AskEvent`), captures (`ScreenEvent`, `imageRef`) are in `events.jsonl`; duration is `endedAt - startedAt`                                 |

## Phased plan

**Phase A — UI only, no change on disk.** Shipped with `feat/threads-ui`:
History groups calls by profile; Home shows the profile's checklist and notes
and how many calls its thread has. "Left open", "Still open / Decided" and call
summaries are **not drawn** until a source exists (an empty column would claim
the last call left nothing open).

**Phase B — small backend, before meetings.**

1. Digest prompt: add `## Summary` (one sentence) first, and "one `- ` bullet
   per item; prefix the owner as `Name:` when said". No new model call (spec
   decision 6, ADR-0045 hold); JSON was rejected because it would sit in every
   Ask's stable prefix and small local models break it.
2. A pure `parseDigestSections(text)` in overlay-core, with a prose fallback.
3. The digest also writes `sessions/<id>/digest.md`; `closeSession` writes
   `stats: {asks, captures, durationMs}` into `session.json` (lazy backfill in
   `listSessions`). New `session:get-digest`. Unlocks the call summary and
   counts in History.
4. `profiles:get-carryover(slug)` → `{items, fromSessionId, fromAt,
digestStatus}`; refuses an entry older than the newest ended session unless
   that session's digest is `complete` ("Last call's summary isn't ready").
5. Checklist `source: "carried"` with `from` / `fromAt`; `session:start` takes
   the ticked carried rows and seeds them (ids `c-<hash(from,text)>`).
6. Home's "Left open" column goes live (the component already takes
   `carried`, `features/home/bring-panel.tsx`).

**Phase C — the spec's meetings backend** (spec §9 PR 1-2, 5): `meetingSlug`
on sessions, `meetings:list`, `memory.md` for Still open / Decided and dedup,
`meetings:assign-sessions` for "Add to thread", history headings with the
session id. Blocked on open questions 1-3.

**Phase D — later.** Suggested thread for a quick call ("Sounds like Acme
renewal" — a proper-noun match is possible but gives false positives),
Export, search across every call.

## Edge cases to keep

- A failed or absent digest must not let an older entry be shown as "last
  call".
- Quick calls still digest into the reserved `quick-call` profile's history;
  Home hides "Left open" for them.
- A refused digest (confidential profile, no local model) yields no items;
  Home must say why rather than show nothing.
- Reassigning a call before its digest ran routes the digest to the new thread
  (ADR-0019 reads the session's own record); after it ran, the summary stays
  in the old target until headings carry the session id.
