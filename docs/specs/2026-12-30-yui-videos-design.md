# Yui product videos: design

> **Status: approved by the owner, in progress (2026-12-30).** Video 1 is built in
> `apps/video` as `YuiDemo`; videos 2 to 5 are not. The owner added three feature scenes to it and
> called it the complete demo, so whether 2 to 5 are still wanted is open. What is built is described in
> [demo-videos](../features/demo-videos.md). After seeing the split view below, the owner chose the
> landing's comparison slider for video 1 instead. "The same image" below holds for content, not bytes:
> antialiasing can differ in a few pixels between two renders.

**Summary.** A new `apps/video` Remotion project renders short product videos for X from the real
desktop components, fed with a fictional call. The owner no longer has to record a clean demo. The
first video shows that Yui stays out of a screen share. Four more reuse its pieces.

| #   | Decision                                                                | Why                                                                                     | Reopen when                                                                               | Lands in                       |
| --- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------ |
| 1   | The project lives in this repository, at `apps/video`                   | It imports the desktop components directly, so a UI change and its video move in one PR | Video work slows other apps' installs or CI, or the project needs to be private or shared | `docs/features/demo-videos.md` |
| 2   | Scenes render the real components with fictional data (owner)           | Recording a real session exposes private history; code renders sharp at any size        | A video must prove something, not illustrate it                                           | same                           |
| 3   | English only (owner)                                                    | The audience is X                                                                       | A Spanish channel wants the same videos                                                   | same                           |
| 4   | 1920x1080, 30 fps, readable with the sound off                          | The app is a landscape desktop, and the same file works on the site and YouTube         | Text is hard to read on a phone after zooming in                                          | same                           |
| 5   | Only sources, fonts and the chosen music are committed; renders never   | Renders can be made again, and binaries stay in git history for good                    | See the hub's demo-videos page                                                            | same                           |
| 6   | No call provider is named until its evidence row has a public recording | The landing already follows this rule; a video cannot be corrected after it is posted   | The rows in `docs/evidence/capture-invisibility.json` get recordings                      | same                           |

**Open questions.** None block video 1. The closing card points to `askyui.app` unless the owner
wants another action.

**Out of scope.** Voice-over, Spanish or vertical versions, automatic publishing, and embedding the
videos on the site.

## The videos

One composition each, built and approved one at a time, in this order.

| #   | Composition      | The one thing it shows                                                        |
| --- | ---------------- | ----------------------------------------------------------------------------- |
| 1   | `YuiInvisible`   | Yui is on your screen and not in what the others receive                      |
| 2   | `YuiTranscribes` | Both sides of the call become text live, separated into you and them          |
| 3   | `YuiAnswers`     | You ask, and the answer uses the call, or a screenshot                        |
| 4   | `YuiReplay`      | Afterwards: audio, word-by-word transcript, recap and the questions you asked |
| 5   | `YuiIntro`       | The whole path in under a minute, made from the scenes above                  |

## Video 1: `YuiInvisible`, about 25 seconds

| Time    | On screen                                                                  | Caption                                   |
| ------- | -------------------------------------------------------------------------- | ----------------------------------------- |
| 0-3 s   | A fictional team call with a shared roadmap                                | You're sharing your screen.               |
| 3-9 s   | The frame splits. Left: rail and panel over the call. Right: only the call | Your Mac / What they see                  |
| 9-16 s  | Left: a question is transcribed, you ask, the answer arrives. Right: same  | Yui listens and answers. They see this.   |
| 16-21 s | "Visible in screen share" turns on, and Yui appears on the right           | Hidden by default. Visible when you want. |
| 21-25 s | Yui mascot and `askyui.app`                                                | Yui for Mac                               |

The call window is generic: no provider's logo or layout, and invented people. A small
"Illustrative example" label stays on screen, as on the landing.

## How it is built

- `Widget`, `Panel` and `ThreadView` take their session data as props. Each frame computes those
  props from a typed script of timed events, so the current frame decides what is shown.
- Some child hooks read `window.api`. A small stub in `apps/video` answers those calls; the desktop
  app is not changed for the videos. If a component cannot be driven that way, stop and report it
  before editing it.
- CSS animations and transitions run on wall-clock time, which makes frames differ between renders.
  A global rule stops them, and the motion that matters is rebuilt from the frame number.
- Versions are pinned to `remotion` 4.0.545, as in Wachiman. Fonts and images load from the project.
- `apps/video` is not a release-please package, so it never gets a version, tag or changelog.
  It has a `check-types` script and joins `verify`; rendering does not run in CI.

**First step, before any scene:** render one still of the real rail and panel. This is the only
unproven part. If it fails, the fallback is rebuilding the two surfaces inside `apps/video`, and the
owner is told first.

## Approaches considered

- **Real components in this repository (chosen).** Stays in step with the app, but a desktop refactor
  can break a video's type check.
- **A separate repository.** Keeps this one smaller, but the desktop components are not a published
  package, so it would need copies that go stale or a new package to maintain.
- **Editing real recordings.** The most convincing, but it exposes private history and must be
  recorded again after each UI change. Still needed as evidence for a provider claim.

## Done when

- Rendering the same frame twice gives the same image.
- With the sound off and at phone width, each caption and the answer can be read.
- `bun run verify` passes, and `docs/features/demo-videos.md` exists with the surviving decisions.
