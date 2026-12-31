---
title: Demo videos
description: The Remotion project that renders Yui's product videos from the desktop app's own components and an invented call.
lastVerified: 2026-12-30
paths:
  - apps/video
  - apps/desktop/src/renderer/src/test/fake-api.ts
  - apps/desktop/src/renderer/src/features/widget/widget.tsx
  - apps/desktop/src/renderer/src/features/panel/panel.tsx
  - apps/desktop/src/renderer/src/features/thread/thread-view.tsx
  - apps/desktop/src/renderer/src/features/ask/ask-panel.tsx
  - apps/desktop/src/renderer/src/features/settings/general-section.tsx
---

## What it does

`apps/video` renders short product videos for X. The rail, the panel and the Settings card in them
are the desktop app's components; the call, the people and the shared document are invented, and
every video says "Illustrative example" while it runs. One video exists: `YuiInvisible` (27.6 s,
silent) shows that Yui stays out of a screen share until "Visible in screen share" is turned on.

Planned, not built: `YuiTranscribes`, `YuiAnswers`, `YuiReplay` and `YuiIntro`
([spec](../specs/2026-12-30-yui-videos-design.md)).

## How it works

- `remotion.config.ts` gives webpack the desktop renderer's two aliases (`@renderer`, `@shared`) and
  an empty module for `node:*` imports, which is what Vite gives the renderer. The desktop app is
  not changed for the videos.
- `stage/yui-runtime.tsx` installs the desktop's own test double as `window.api`, replaces what the
  capture engine reports, and wraps the scene in the app's provider tree. Nothing records,
  transcribes or calls a model.
- `stage/surfaces.tsx` renders the real `Widget` and `Panel` from props. Each frame computes those
  props from `call.ts` and the video's timeline, so the frame number alone decides what is shown.
- `stage/settle.ts` holds each frame until the fonts are loaded, the components have stopped
  changing the page and the result is painted. CSS transitions are off, and each CSS animation is
  set to the frame's own time.
- `stage/shared-screen.tsx` draws the shared screen, and `stage/pane.tsx` frames it with a camera.
  "Your Mac" and "What they see" are the same screen; only one of them has Yui on it.
- `check-types` runs in `verify`. Rendering does not run in CI. `apps/video` is not a release-please
  package, so it has no version, tag or changelog.

## Decisions

- **The project lives in this repository.** Why: it imports the desktop components directly, so a UI
  change and its video move in one PR. Rejected: a separate repository, which would need copies that
  go stale or a published package. Reopen when: video work slows other apps' installs or CI, or the
  project must be private or shared.
- **Real components, invented data.** Why: recording a real session exposes private history, and
  code renders sharp at any size. Rejected: editing real recordings. Reopen when: a video must prove
  something instead of illustrating it.
- **English only.** Why: the audience is X. Rejected: a Spanish version of each video. Reopen when:
  a Spanish channel wants them.
- **1920x1080 at 30 fps, readable with the sound off.** Why: the app is a landscape desktop, and one
  file works on X, the site and YouTube. Rejected: a vertical version. Reopen when: text is hard to
  read on a phone even after the camera moves in.
- **Only sources, fonts and the chosen music are committed; renders never are.** Why: any commit can
  render them again, and git keeps binaries forever. Rejected: committing the final MP4. Reopen
  when: the hub's
  [demo-videos page](https://github.com/csdev19/general-knowledge/blob/main/product/demo-videos.md)
  changes.
- **No call provider is named until its evidence row has a public recording.** Why: the landing
  follows the same rule, and a posted video cannot be corrected. Rejected: listing the providers
  that passed without a recording. Reopen when: rows in `docs/evidence/capture-invisibility.json`
  get recordings.

## Gotchas

- Two renders of one frame show the same content but are not always the same bytes. Edges can differ
  by antialiasing: at most 137 of 2 million pixels in any frame, across four full renders on
  2026-12-30. A larger difference means a component had not settled.
- The thread follows its last line only when a row changes. The panel's footer can change height
  after that, so `settle.ts` puts the thread back at its end whenever the page changes.
- Providers read their first value once. `YuiRuntime` gives the tree a new key when visibility or
  the question's phase changes; a new kind of state needs the same.
- Captions and typed text are sent when they change. A panel that mounts while one is already on
  screen, without a new key, does not get it.
- The composer keeps its text to itself, so the video types into the real input with an `input`
  event. That input sets no colour or font, and `video.css` gives it the panel's.
- Remotion warns that it wants another `zod` version. It concerns `@remotion/zod-types`, which this
  project does not use.
