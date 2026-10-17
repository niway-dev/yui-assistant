# ADR 0045 — Notes stay with the session; memory changes only through review

- **Status:** partially superseded by ADR-0048 for carried-item action semantics; retained notes/review principles remain design-only. See
  `docs/specs/2026-10-16-meeting-threads-design.md` and `docs/plans/2026-10-16-meeting-threads.md`.
- **Date:** 2026-10-16
- **Spec:** `docs/specs/2026-10-16-meeting-threads-design.md` §5–§6. **Depends on:** ADR-0042. **Respects:** ADR-0019 (a digest resolves against its own session), N8 (nothing in the stable prefix depends on the clock or the conversation), D24 (digest attempts).

## Amendment (2026-10-16)

[ADR-0048](0048-profiles-are-reusable-help-threads-own-continuity.md) clarifies that marking a carried row addressed changes the session and queues a suggestion, not a direct memory write. An explicitly labeled Resolve action is a human memory edit with provenance and undo. Session-owned notes and review of generated suggestions remain. This resolves ambiguous writer wording; no extraction or automation reopen condition is asserted. Original decision text is preserved below.

## Context

The owner asked for a notes pad inside the call ("why leave for another
screen if we can use it as a notes app") and for the next call to start from
what the last one left open. Both briefs insist on a boundary: a note the
person typed is their hypothesis, not an agreed fact, and the model must not
treat it as one; and the brief's rule for memory is that generated
interpretations are inspectable, correctable and never applied silently.

The digest today already extracts `## Agreements` and `## Open items` from
the transcript (`DIGEST_INSTRUCTIONS`), and appends the whole summary to
`history.md`. That is raw material for memory, not memory.

## Decision

1. **Preparation notes live on the thread until the call starts**
   (`meetings/<slug>/prepare.md`), then move into the session's `notes.md`
   under a `## Before the call` heading and the thread's draft is emptied.
   If no call starts, the draft stays with the thread.
2. **In-call notes autosave to `sessions/<id>/notes.md`** (debounced ≈500 ms,
   flushed on blur, tab change and session end, capped at 50,000 characters,
   atomic writes). They are part of the session record whatever happens to
   the digest.
3. **Notes reach the model as the person's own words, in the volatile
   suffix:** Asks get the tail of `notes.md` (last 4,000 characters) under
   `## My notes for this call`; the digest input gets the whole file under
   `## My notes` with an instruction to treat them as the person's statements.
   They never enter the stable prefix (N8) and never become reference notes
   or memory by themselves.
4. **The digest does not write memory.** It appends to `history.md` as today
   and derives **suggestions** by parsing its own output: `open-item` from
   `## Open items`, `decision` from `## Agreements`, `resolve` when an
   agreement matches an existing open item. They are stored as `pending` in
   `sessions/<id>/review.json`. No second model call.
5. **`memory.md` has four writers and no others:** a reviewed suggestion
   (`meetings:resolve-review`, accepted or edited), an explicit edit from the
   thread overview (`meetings:update-memory`), ticking a carried item during
   a call (which queues a `resolve` suggestion rather than writing directly),
   and the migration's one-time seed from the newest digest (ADR-0044).
6. **"Review later" leaves suggestions pending** and blocks nothing; the
   thread shows a count. Dismissing a suggestion records the verdict and
   deletes nothing: the transcript, the digest entry and the notes stay.
7. **Carried items keep their origin.** A carry-over row is
   `source: "carried"` with `from` and `fromAt`; bringing an item into a call
   and marking it done are separate controls and separate writes, and done in
   the new call never edits the old session's checklist.

## Alternatives rejected

- **Append in-call notes to the thread's `history.md` automatically** (brief
  #141's proposal, "keep as history"). Simple and matches the owner's words.
  Rejected: private scribbles would reach every future Ask of the thread as
  if they were summaries; the session keeps them, the review decides what
  becomes memory.
- **A second model call to extract commitments and update memory.** Better
  recall. Rejected for v1: no replay eval exists to measure false positives,
  and D24's attempt accounting would need a second ledger. The brief parks it
  until an eval suite exists.
- **Auto-apply suggestions and let the person undo.** Fewer clicks.
  Rejected: an undo needs the person to notice; a pending list is the same
  click count with the mistake not yet in the prompt.
- **Write notes into `context/*.md`** (the profile's reference notes).
  Rejected in #141 already: it mixes the per-call log with curated reference
  material and every Ask would carry stale call notes for ever.

## Consequences

- Two new small stores in main (`SessionNotesStore`, `ReviewStore`), one
  panel tab, one review surface after the call.
- The digest's output parser becomes load-bearing for suggestions; it is the
  same strict section parsing `parseHistoryEntries` already relies on, and a
  parse miss costs a missing suggestion, never a wrong memory write.
- `memory.md` bounds (ADR-0042) are enforced in `resolve-review`, so a long
  thread sees the oldest resolved items drop off the file, not the open ones.

## Non-goals

- Timestamped note anchors into the transcript (a `[mm:ss]` helper is a UI
  nicety, not a storage decision), rich text, attachments.
- Suggestions from preparation notes or from the transcript directly.

## What would reopen this

- A replay eval suite of recorded calls exists and shows the digest misses
  most commitments; then a dedicated extraction call with its own budget and
  ledger is designed.
- The owner reviews so rarely that pending suggestions pile up past a few
  calls; then an expiry or an "apply low-risk resolves automatically" rule is
  designed, with the mark the spec's open question 2 describes.
