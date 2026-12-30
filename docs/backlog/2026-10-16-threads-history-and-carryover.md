# Threads: grouped History and per-call actionables — research

**Date:** 2026-10-16. **Status:** research input, code facts only. The product
questions it raised are settled by ADR-0048 and its amendment; the plan lives
in `docs/specs/2026-10-16-profiles-threads-and-session-launch.md` (§9–§14).
What this file adds is the inventory of today's code and the edge cases the
technical contract must cover.

## Summary (one minute)

- History can group calls by `profileSlug` with no change on disk. That is a
  view, not a thread (ADR-0048): `feat/threads-ui` labels it "By profile".
- Per-call summaries and actionables reach no UI today. The digest writes
  `## Agreements` / `## Open items` / … into the profile's `history.md`, with
  no session id in the heading and no copy in the session folder; only Ask
  reads it. Under spec §10 that file becomes read-only legacy history, so the
  path forward stores each summary with its session.
- The pipeline is summary → suggestions → review → thread open items and
  decisions; a selected open item becomes a carried row in one session's
  checklist (spec §4, §14). Not "summary → checklist".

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

## Technical notes for the contract

Findings from the research that the revised plan can reuse. They do not
decide anything the spec has not.

- **Digest output.** Adding a one-sentence `## Summary` and "one `- ` bullet
  per item, `Name:` prefix when an owner is said" to the existing prompt costs
  no extra model call. A JSON block was judged worse: it would sit in the
  prompt and breaks on small local models.
- **Parsing.** A pure `parseDigestSections(text)` in overlay-core, with a
  prose fallback, is the cheap source for suggestions. The digest's own
  output is a suggestion source, never memory (ADR-0045, ADR-0048).
- **Per-session copy.** Writing `sessions/<id>/digest.md`, and `stats: {asks,
  captures, durationMs}` into `session.json` at close (with a lazy backfill
  in `listSessions`), gives History its one-line summary and counts without
  re-reading `events.jsonl`.
- **Checklist rows.** A carried row needs `source: "carried"` with `from` /
  `fromAt`; today's sanitiser drops unknown sources, so the type, the store's
  sanitiser and the snapshot guard change together.
- **Ask's checklist.** Ask reads the profile's `checklist.md`, not the
  session's list; carried rows reach Asks only once Ask reads the session
  checklist (spec §13, variable part).

## Edge cases to keep

- A failed or absent digest must not let an older entry be shown as "last
  call".
- Quick calls still digest into the reserved `quick-call` profile's history
  today; under spec §10–§11 that stops, and they feed no shared memory.
- A refused digest (confidential profile, no local model) yields no items;
  Home must say why rather than show nothing.
- Reassigning a call before its digest ran routes the digest to the new thread
  (ADR-0019 reads the session's own record); after it ran, the summary stays
  in the old target until headings carry the session id.
