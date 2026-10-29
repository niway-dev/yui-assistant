# ADR 0090 — Scripts are app-wide Markdown files the model never reads; the Script tab reads them

- **Status:** implemented on `feat/desktop-scripts` (2026-10-29); not verified live.
- **Date:** 2026-10-29
- **Spec:** [App-wide scripts](../specs/2026-10-29-app-wide-scripts-design.md).
- **Supersedes:** [ADR 0089](0089-the-script-tab-reads-the-profile-notes.md) (its reopen condition
  "the owner wants a script the model must not read" is met).
- **Relates to:** [ADR 0088](0088-solo-sessions-are-a-session-kind.md) (solo sessions, where the
  script matters most), [ADR 0073](0073-no-native-popups-in-the-renderer.md) (picker and dialogs
  are in-DOM), [ADR 0066](0066-visible-in-screen-share-is-a-product-mode.md) (scripts are as
  visible as everything else in "Visible in screen share"), the profile folder contract
  (`desktop/flow/profiles.mdx`, "Data").

## Context

ADR-0089 made the panel's Script tab a reader for the current profile's reference notes
(`context/*.md`). Those notes are also profile material: every context Ask, Assist, recap and
digest may send them to the model. The owner now wants the two kept apart. A script is a text to
deliver (a video script, talking points); reference material is what Yui reads to answer (a CV,
a product sheet). Mixing them means a script inflates and steers every prompt, and a CV shows up
in the Script picker.

The owner also reuses one script across profiles, starts sessions with no profile at all (Quick
call, solo), and wants to save a pasted script mid-session without being asked which profile it
belongs to.

## Decision

1. **A script is an app-wide document**, one Markdown file per script in
   `<userData>/scripts/<title>.md`, a sibling of `profiles/`. It belongs to no profile, so
   deleting a profile never deletes a script, and every profile (or none) sees the same list.
2. **The model never reads a script.** No prompt, payload, context preparation, recap, digest or
   tool imports the scripts store (`packages/overlay-core/src/scripts.ts`). Import-boundary tests
   in `overlay-core` and `apps/desktop` fail if one does. Reference material keeps reaching the
   model exactly as before.
3. **The Script tab reads scripts only**, in every session kind, with or without a profile. Same
   reader as ADR-0089 (one at a time, in-DOM picker, Markdown in reading type, size control,
   per-script scroll), plus **New**, **Edit** and **Delete** from the tab.
4. **Picker order is most recently used first**, and the tab opens on the last-used script. "Used"
   means opened in the tab, created or edited. It is stored in one hidden index,
   `scripts/.recent.json` (`{ "version": 1, "lastUsedAt": { "<filename>": <epoch ms> } }`);
   a script missing from it falls back to its file's mtime.
5. **The title is the filename.** A new script is prefilled `Script YYYY-MM-DD HH.MM` (a dot, since
   `:` is not valid in a filename). Characters a filename cannot hold become `-`. A taken name gets
   ` (2)`, ` (3)`… instead of an error, for create and for rename.
6. **Writes are atomic and revisioned** like profile notes (`atomic-file.ts`): an edit names the
   revision it read, and a hand edit on disk since then is reported, not overwritten.
7. **A Scripts screen in the main window** lists every script (title, size, last used) with the
   same New, Edit and Delete dialogs. Both windows follow one `scripts:changed` broadcast.

## Alternatives rejected

- **Per-profile scripts** (`profiles/<slug>/scripts/*.md`, the ADR-0089 shape with a separate
  folder). Rejected: a script reused across profiles would be copied and drift; a session with no
  profile would have none; saving mid-session would need a "which profile?" question; deleting a
  profile would take its scripts with it.
- **Plain `.txt`.** Rejected: the tab already renders Markdown, a pasted script keeps its
  headings and emphasis, and future voice-following can match speech against the plain-text
  projection of the Markdown tree (remark nodes carry source positions), while Markdown can later
  mark parts that are not spoken (stage directions, comments).
- **Keep reading reference notes (ADR-0089).** Rejected by the owner: a script must not reach the
  model, and reference material (the CV) must not clutter the reader.
- **Recency in each file's frontmatter or mtime.** Rejected: opening a script would rewrite the
  person's own document and change its revision, racing any open editor; mtime cannot record a
  read without a write.

## Consequences

- New IPC: `scripts:list`, `scripts:get`, `scripts:save`, `scripts:delete`, `scripts:mark-used`,
  and the broadcast `scripts:changed`. Every filename is validated in main (one `.md` path segment,
  no leading dot) before it reaches disk; the pure store re-checks it.
- The panel no longer needs the profile's notes for the tab; its badge and the rail's Script row
  count scripts.
- The main window sidebar gains **Scripts** between Profiles and History.
- The profile editor's Reference material says Yui reads those files to answer; the Scripts screen
  and the empty Script tab say scripts are only for the person and never sent to the AI.
- The owner's CV stays in reference material and no longer appears in the Script tab.
- In a solo session, Help me cannot see the script the person is reading. Accepted: that is what
  "never sent" means; pasting a passage into Ask remains possible.
- Scripts can be seen in a screen share when the session runs "Visible in screen share", like
  every other Yui surface.
- Saving a script never needs the session to stop: scripts are not under the profile lock.

## Non-goals

- A default script per profile; moving existing reference notes into scripts.
- Voice-following or auto scroll; search in the picker; a rich-text editor.
- Exporting scripts with a profile.

## What would reopen this

- A **default script per profile** becomes needed (a profile should open on its script).
- Scripts must **travel with an exported profile**.
- **Voice-following** needs structure Markdown cannot give (timing, cues per sentence).
- The owner wants Yui to see the script on demand (a "use this script" source in Ask); then a
  per-action source, not a change to this rule, is designed.
