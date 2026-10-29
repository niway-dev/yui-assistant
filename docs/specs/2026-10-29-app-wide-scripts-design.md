# App-wide scripts — design

> **Status:** implemented on `feat/desktop-scripts` (2026-10-29), not verified live. Supersedes the
> Script-tab part (decisions 8–9) of
> [Solo sessions and the Script tab](2026-10-29-solo-sessions-and-script-tab-design.md).

## Summary (one minute)

The panel's Script tab used to read the current profile's reference notes, which also go to the
model. The owner wants a script (a text to deliver) kept apart from reference material (what Yui
reads to answer). A **script** becomes its own document: one Markdown file in an app-wide
`scripts/` folder, tied to no profile, **never sent to the model**. The Script tab shows only
scripts, most recently used first, and can create, edit and delete them through an in-DOM dialog.
A new **Scripts** screen in the main window lists them with the same actions. Both windows update
live. Copy on both sides says which is which: reference material is what "Yui reads to answer";
scripts are "only for you to read during a session. Never sent to the AI."

| #   | Decision                                                                                                                         | Why                                                                                                                         | ADR        |
| --- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------- |
| 1   | Scripts are app-wide files, `<userData>/scripts/<title>.md`, owned by no profile                                                 | One script serves many profiles and sessions with none; deleting a profile must not delete scripts; no "which profile?" ask | 0090 (new) |
| 2   | No prompt, payload, recap, digest or tool reads a script; import-boundary tests guard it                                         | The owner's rule: a script is for the person only                                                                           | 0090 (new) |
| 3   | The Script tab reads scripts only (no more profile notes), in every session kind, with or without a profile                      | Reference material (the CV) stops cluttering the reader; the reader works in Quick call and solo                            | 0090 (new) |
| 4   | Picker order: most recently used (opened, created, edited); the tab opens on the last-used one. Stored in `scripts/.recent.json` | Clutter is handled by recency before search exists; a read must not rewrite the person's file                               | 0090 (new) |
| 5   | Markdown, not `.txt`                                                                                                             | Renders as today; future voice-following can match the plain-text projection of the mdast tree                              | 0090 (new) |
| 6   | New / Edit / Delete in the tab and on a Scripts screen; one shared dialog; title prefilled `Script YYYY-MM-DD HH.MM`             | Saving a pasted script mid-session is the main use; the main window is where scripts are tidied                             | 0090 (new) |
| 7   | A taken title gets ` (2)`, ` (3)`… on create and on rename                                                                       | Never an error for a name the person did not pick on purpose                                                                | 0090 (new) |
| 8   | `scripts:changed` broadcast to every window                                                                                      | The existing pattern (`meetings:changed`, `checklist:changed`)                                                              | —          |
| 9   | ADR-0089 superseded; its decision text stays, Status and an Amendment record the fact                                            | Its own reopen condition is met                                                                                             | 0089       |

### Open questions

1. **Search in the picker.** Recency is the answer to clutter for now; a filter field inside the
   in-DOM picker is the next step if the list grows past about 15.
2. **Visual design** of the Scripts screen is intentionally plain; the owner will refine it.
3. **Hand-dropped files** are listed with their mtime as "last used" until opened once. Good
   enough, or should the screen offer an "Open folder" action? Not built.

### Out of scope

A default script per profile. Voice-following or auto scroll. Moving existing reference notes into
scripts (the owner moves what they want by hand). Search in the picker. A rich editor. Exporting
scripts with a profile.

## 1. Edge cases

- **Session with no profile** (Quick call, solo): the tab lists every script; nothing depends on
  the profile.
- **The same script across profiles:** one file, one list; no copies to drift.
- **Deleting a profile** deletes its folder only; `scripts/` is a sibling and untouched.
- **Saving mid-session:** a script is not under the profile editor's session lock, and there is no
  owner to choose, so New in the panel saves straight away.
- **Picker clutter:** most recently used first, so the scripts in play sit at the top. Search
  later (open question 1).
- **Screen share:** in "Visible in screen share" mode the panel, and so the script, can be seen,
  like every other Yui surface (ADR-0066). Hidden mode keeps it out of the capture.
- **The owner's CV** stays in reference material, keeps reaching the model, and no longer appears
  in the Script tab.
- **Solo "Help me"** cannot see the script being read. Accepted trade-off: "never sent" has no
  exceptions; a passage can still be pasted into Ask.
- **Rename onto a taken name** gets a suffix; a case-only rename (`intro` → `Intro`) is allowed.
- **Hand edit on disk while the dialog is open:** Save is refused with a revision conflict and the
  dialog keeps the draft (same model as profile notes).
- **Deleted in the other window while open in the tab:** the tab falls back to the most recent
  script.

## 2. Storage

```
<userData>/scripts/
  Intro video.md
  Script 2026-10-29 14.05.md
  .recent.json        { "version": 1, "lastUsedAt": { "Intro video.md": 1761746700000 } }
```

- Filename = title + `.md`. The title is sanitized: `/ \ : * ? " < > |` and control characters
  become `-`, whitespace collapses, leading dots are dropped, a typed `.md` is dropped, at most 100
  characters. An empty result is refused.
- Accepted filenames follow the profile-note rule (one path segment, no leading dot, `.md`), so the
  index file and anything hidden are never listed or addressable.
- Writes: `writeAtomicRevisioned` (temp file then rename) with the revision the editor read.
  Mutations on the folder run one at a time in main.
- Recency: why an index and not frontmatter or mtime is ADR-0090's "Alternatives rejected".
- Store: `packages/overlay-core/src/scripts.ts` (Node; main only).

## 3. IPC

| Channel             | Direction           | Payload → result                                                                                      |
| ------------------- | ------------------- | ----------------------------------------------------------------------------------------------------- |
| `scripts:list`      | renderer → main     | → `ScriptDto[]`, most recently used first                                                             |
| `scripts:get`       | renderer → main     | `filename` → `ScriptDto \| null`                                                                      |
| `scripts:save`      | renderer → main     | `{ filename: string \| null, title, content, expectedRevision }` → `ScriptOperationResult<ScriptDto>` |
| `scripts:delete`    | renderer → main     | `{ filename, confirmed: true }` → `ScriptOperationResult<undefined>`                                  |
| `scripts:mark-used` | renderer → main     | `filename` → `void`                                                                                   |
| `scripts:changed`   | main → every window | none; re-read `list()`                                                                                |

`filename: null` creates; a filename edits (and renames when the title changed). Every input is
validated in main; a revision conflict returns `{ ok: false, error: { kind: "revision-conflict" },
current }` instead of throwing, as the profile channels do.

## 4. The Script tab

- Header: the in-DOM picker (titles, most recent first), "n of N", New, Edit, Delete (icon
  buttons with accessible names, no `title`), the size control.
- Opening a script from the picker marks it used. The selection is pinned while the session lasts,
  so an edit in the main window that reorders the list never swaps the text being read; a new
  session opens on the most recently used script.
- Empty state: "No scripts yet." / "Only for you to read during a session. Never sent to the AI."
  and a **New script** button.
- The composer stays (ADR-0089 decision 4 still holds).

## 5. The dialog

In-DOM, fixed inside the window that opened it, `role="dialog"`. A title field prefilled
`Script YYYY-MM-DD HH.MM` (local time; localized word), a large textarea, Cancel and Save. Save is
disabled while the text is empty. Escape, Cancel or a click on the backdrop closes it. Focus goes
to the textarea on open, so a paste lands at once. Edit opens the same dialog with the script's
title and text. Delete asks through the same in-DOM confirmation as profiles.

## 6. The Scripts screen

Sidebar entry **Scripts** (scroll icon) between Profiles and History, with a count. A header with
the explanation line and **New script**; one row per script: title, size, "Last used …", Edit,
Delete. Plain on purpose (open question 2).

## 7. Copy

- Profile editor, Reference material: "Yui reads these to answer your questions."
- Scripts screen and the Script tab's empty state: "Only for you to read during a session. Never
  sent to the AI."
- The rail's Script row: the script count, or "No scripts".

## 8. Tests

Store (create, suffix, rename, case-only rename, revision conflict, delete, invalid filename,
recency, corrupt index, concurrent writes, import boundary); IPC handlers (validation, broadcast,
conflict result); dialog (prefill, Save disabled, Escape); Script tab (scripts not notes, order,
selects the new script, empty state); Scripts screen; desktop import boundary.
