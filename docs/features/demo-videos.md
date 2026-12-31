---
title: Demo videos
description: The Remotion project that renders Yui's product videos from the landing's and the desktop app's own components.
lastVerified: 2026-12-30
paths:
  - apps/video
  - apps/desktop/src/renderer/src/test/fake-api.ts
  - apps/desktop/src/renderer/src/features/widget/widget.tsx
  - apps/desktop/src/renderer/src/features/panel/panel.tsx
  - apps/desktop/src/renderer/src/features/thread/thread-view.tsx
  - apps/desktop/src/renderer/src/features/ask/ask-panel.tsx
  - apps/web/src/components/landing/call-screen.tsx
  - apps/web/src/styles/landing.css
---

## What it does

`apps/video` renders short product videos for X from components the product already has. The calls
and the people in them are invented, and every video says "Illustrative example" while it runs. One
video exists: `YuiDemo` (31.4 s, silent). It uses the landing's comparison slider to show that Yui
stays out of a screen share until you make it visible, then three short calls: a fact answered by
OpenAI, code by Anthropic, and a chart on screen sent to Gemini together with what was said.

Planned, not built: `YuiTranscribes`, `YuiAnswers`, `YuiReplay` and `YuiIntro`
([spec](../specs/2026-12-30-yui-videos-design.md)).

## How it works

- `stage/share-slider.tsx` draws the landing's `CallScreen` twice and clips the top copy at the
  divider, as `share-compare.tsx` does with a pointer. The video passes `text` to it so that words
  arrive over time and the title names no call provider.
- `demo/features-scene.tsx` draws the three calls from its `BEATS` list, with the landing's styles.
  Its AI selector is an illustration, not an app screen.
- `remotion.config.ts` gives webpack the desktop renderer's two aliases (`@renderer`, `@shared`),
  one for the web app (`@web`) and an empty module for `node:*` imports, which is what Vite gives
  the renderer. The desktop app is not changed for the videos.
- For the next videos, which show the app itself, `stage/yui-runtime.tsx` installs the
  desktop's own test double as `window.api`, replaces what the capture engine reports, and wraps
  the scene in the app's provider tree. Nothing records, transcribes or calls a model.
- `stage/surfaces.tsx` renders the real `Widget` and `Panel` from props. Each frame computes those
  props from `call.ts` and the video's timeline, so the frame number alone decides what is shown.
- `stage/settle.ts` holds each frame until the fonts are loaded, the components have stopped
  changing the page and the result is painted. CSS transitions are off. A looping CSS animation is
  set to the frame's own time, and one that plays once is shown at its end.
- `check-types` runs in `verify`. Rendering does not run in CI. `apps/video` is not a release-please
  package, so it has no version, tag or changelog.

## Decisions

- **The project lives in this repository.** Why: it imports the desktop components directly, so a UI
  change and its video move in one PR. Rejected: a separate repository, which would need copies that
  go stale or a published package. Reopen when: video work slows other apps' installs or CI, or the
  project must be private or shared.
- **One screen with a divider for "what you see" and "what they see".** Why: the owner chose the
  landing's slider; Yui vanishing at the line reads at once. Rejected: two framed views side by
  side, which had to crop Yui to keep it readable. Reopen when: the landing changes its comparison.
- **One AI per invented call.** Why: the app fixes the model for a session, so switching inside one
  call would show something it cannot do. Rejected: one call answered by three AIs. Reopen when: the
  model can change during a session.
- **Real components, invented data.** Why: recording a real session exposes private history, and
  code renders sharp at any size. Rejected: editing real recordings. Reopen when: a video must prove
  something instead of illustrating it.
- **English only.** Why: the audience is X. Rejected: a Spanish version of each video. Reopen when:
  a Spanish channel wants them.
- **1920x1080 at 30 fps, readable with the sound off.** Why: the app is a landscape desktop, and one
  file works on X, the site and YouTube. Rejected: a vertical version. Reopen when: text is hard to
  read on a phone.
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

- Two renders of one frame show the same content but are not always the same bytes. Across four full
  renders of the slider scene on 2026-12-30, edges differed by antialiasing in at most 253 of 2 million
  pixels per frame, and in up to 18,490 while the whole picture fades out. If the content itself
  differs, a component had not settled.
- The thread follows its last line only when a row changes. The panel's footer can change height
  after that, so `settle.ts` puts the thread back at its end whenever the page changes.
- Providers read their first value once. `YuiRuntime` gives the tree a new key when visibility or
  the question's phase changes; a new kind of state needs the same.
- The landing gets `margin: 0` on paragraphs from Tailwind, which the desktop's sheet does not load,
  so `video.css` repeats it. `video.css` also enlarges the slider's text for phones.
- Captions and typed text are sent when they change. A panel that mounts while one is already on
  screen, without a new key, does not get it.
- The composer keeps its text to itself, so the video types into the real input with an `input`
  event. That input sets no font, so `video.css` gives it Geist; the app shows the system's font.
- Remotion warns that it wants another `zod` version. It concerns `@remotion/zod-types`, which this
  project does not use.
