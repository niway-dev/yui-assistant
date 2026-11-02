# ADR 0089 — The Script tab reads the profile's reference notes; there is no script document

- **Status:** superseded by [ADR 0090](0090-app-wide-markdown-scripts-kept-out-of-the-model.md)
  (2026-10-29): the Script tab now reads app-wide scripts, not the profile's notes. Was implemented
  on `feat/desktop-script-tab` (2026-10-29); not verified live.
- **Date:** 2026-10-29
- **Spec:** [Solo sessions and the Script tab](../specs/2026-10-29-solo-sessions-and-script-tab-design.md).
- **Relates to:** [ADR 0088](0088-solo-sessions-are-a-session-kind.md) (the solo kind this tab
  serves first), [ADR 0045](0045-notes-stay-with-the-session-memory-changes-only-through-review.md)
  (session notes are a different thing), [ADR 0073](0073-no-native-popups-in-the-renderer.md) (the
  note picker is in-DOM), the profile folder contract (`desktop/flow/profiles.mdx`, "Data").

## Context

The owner wants to read a prepared text during a session: a video script, talking points, a
rehearsal. The text is written before the session. Today the only place in the product that holds
a person's prepared text is the profile's **reference material**, `context/*.md`, which the
profile editor already creates, edits, drops in and deletes, and which already reaches the model
as profile material on every context Ask and Assist. Nothing shows those notes during a session:
the rail says "3 documents" and the panel has no tab for them.

The checklist shows the obvious alternative shape: a template in the profile (`checklist.md`)
seeded into a per-session copy (`checklist.json`) that is the only truth for that session. A
script could copy that pattern with a `script.md` and a session copy. The owner answered that the
text should be put in "before starting, as config, like notes: note 1, note 2, note 3, showing
what is in the text legibly, as it already exists".

## Decision

1. **The notes are the script.** The panel's **Script tab** reads the current profile's
   `context/*.md` notes through the existing `profiles.get(slug)` snapshot and shows them **one at
   a time**: an in-DOM note picker, the note rendered as markdown in reading type, manual scroll,
   a three-step size control. No new document, no per-session copy, no new IPC channel, no new
   store.
2. **No editing in the panel.** Notes are written in the profile editor before the session, which
   is locked while one runs. The tab is a reader.
3. **In every session kind**, with a rail row like Checklist (expanded and slim) that opens the
   panel on the tab. The tab ships before the solo kind exists.
4. **The composer stays** on the Script tab, so Help me and Ask are one press away while reading.
5. **Nothing changes in prompts.** Notes already go to the model under the existing source
   policy; reading one adds nothing and removes nothing.

## Alternatives rejected

- **A `script.md` template seeded into a per-session copy (the checklist pattern).** The most
  consistent shape, and it would let the panel edit the session's copy. Rejected for now: it adds a
  document, a store, three IPC channels and an editor card for text the owner already keeps as
  notes; the owner wants the reading surface first. The pattern remains the fallback if a script
  turns out to need structure (see reopen).
- **Paste-only, per session, nothing in the profile.** Fastest to build. Rejected: every session
  starts empty, and a "video script" profile could not bring its text.
- **A notes tab in the sense of ADR-0045 (in-call notes, `sessions/<id>/notes.md`).** Rejected:
  that is the person's writing during a call, a different thing with its own review semantics;
  mixing them would make "notes" mean two things.
- **Show every note concatenated.** Rejected by the owner: one at a time, for focus.

## Consequences

- `PANEL_TABS` gains `script` (label, icon, badge with the note count, body); `panel:show-tab`
  needs no change since `isPanelTab` is the only validation.
- The panel window reads `profiles.get`, which returns the whole editor snapshot (instructions and
  checklist included). It is a local IPC call of a few kilobytes; acceptable, and nothing new
  crosses the boundary.
- The note picker and the size control are in-DOM (`ui/listbox.tsx` or `ui/select.tsx`), never a
  native `<select>` (ADR-0073); the lint rule keeps it so.
- The Profiles editor's "Reference material" copy should say the notes can be read during a
  session; the flow pages for the panel and the rail describe the tab and the row.
- A hand edit of a note on disk during a session shows on the next session, not live.

## Non-goals

- Editing, creating or reordering notes from the panel.
- A per-session script, or a script that is kept out of the model's material.
- Voice-following scroll, auto-scroll, a scroll speed control.
- A size setting that persists (spec, open question 4).

## What would reopen this

- Voice-following scroll is wanted: it needs a positional model of the script (paragraphs,
  sentences, the current line), which markdown notes do not give; then a structured script
  document, likely the checklist pattern, is designed.
- The owner wants a script the model must **not** read (a text to deliver that is not reference
  material); then script and notes separate.
- Notes grow large enough that `profiles.get` on tab open is slow in a real session (over about
  50 ms); then a notes-only read channel is added.

## Amendment (2026-10-29)

The second reopen condition above was met: the owner wants a script the model must not read.
[ADR 0090](0090-app-wide-markdown-scripts-kept-out-of-the-model.md) separates them. The Script tab
now reads app-wide scripts (`<userData>/scripts/*.md`), which no prompt reads, and offers New,
Edit and Delete; it no longer shows the profile's `context/*.md` notes. Reference material is
unchanged and keeps reaching the model. Decision 4 (the composer stays on the tab) and the in-DOM
picker and size control carry over. The rail's Script row and the tab's badge count scripts.
