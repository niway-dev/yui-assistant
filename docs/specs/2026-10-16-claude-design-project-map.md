# Claude Design project map

**Date:** 2026-10-16
**Status:** reference. Describes where the product's design prototypes live and what each file is for, so a session does not have to rediscover it. Not a design decision record; the briefs and ADRs own those.

**Project:** "Asistente invisible para screenshots", https://claude.ai/design/p/b794d6a2-22f2-442a-850d-f9df797d9a7b. Bound design system: Niway (`_ds/niway-design-system-e453ae58-…`, tokens in `tokens/*.css`, guidance in `readme.md`).

## How the repo and the project relate

- The repo owns intent: briefs in `docs/specs/`, decisions in `docs/adr/`, plans in `docs/plans/`.
- The project owns visuals: `.dc.html` files the owner edits in the Claude Design editor.
- A Claude Code session can read and write project files through the Claude Design MCP, but it cannot instruct the Claude Design agent. When the owner wants Claude Design itself to build something, the inputs go into the project's `docs/` folder and the owner prompts the app directly.

## Files

| File                                                                                         | Holds                                                                                                                                                                                          | Status                                                                                                                                     |
| -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `Yui Onboarding v2.dc.html`                                                                  | O1 access, O2 readiness, O3 first conversation and the empty S3 landing, with seven prototype scenarios and a demo reset                                                                       | Canonical for onboarding; implemented in code by PR #145 (profile, not thread, in O3)                                                      |
| `Yui Meetings.dc.html`                                                                       | S2 Meetings library, S3 thread overview, S7 new thread, S8 organise calls (dialog inside S2), S9 ask about a thread, Settings › Assistant styles                                               | Canonical for the threads UI; the code follows `docs/plans/2026-10-16-meeting-threads.md`                                                  |
| `Yui Meetings 2.dc.html`                                                                     | S4 session detail, S6 after-call review                                                                                                                                                        | Canonical; split from the file above to stay under the editor's size guidance                                                              |
| `Yui Website.dc.html`, `Yui Features.dc.html`                                                | The owner's own landing explorations                                                                                                                                                           | Owner-edited; visual reference for the landing                                                                                             |
| `Yui Website v2.dc.html`, `Yui Features v2.dc.html`, `yui-site-v2.css`                       | A Claude Code attempt at the landing from the website brief and copy                                                                                                                           | Rejected by the owner (2026-10-15). Disposable; delete when convenient                                                                     |
| `Yui onboarding.dc.html`, `YuiApp.dc.html`, `YuiHome.dc.html`                                | The earlier eight-step setup and the base app canvas                                                                                                                                           | Superseded by Onboarding v2 and the Meetings files; kept for comparison                                                                    |
| `App 6 Call Replay.dc.html`, `CallReplayScene.dc.html`                                       | The Call replay screen (History → a past call): two lanes, one playhead, transcript panel, Subtitles, Export; variants full / detail / subtitle / noaudio / miconly, ghost and solid materials | Canonical for Call replay; implemented by `docs/plans/2026-10-24-call-audio-replay.md` (spec `2026-10-24-call-audio-replay-and-recaps.md`) |
| `Yui Dashboard.dc.html`, `Yui Account.dc.html`                                               | Owner explorations (2026-10-15)                                                                                                                                                                | Not yet discussed in a session                                                                                                             |
| `docs/2026-10-15-yui-website-implementation-brief.md`, `docs/2026-10-15-yui-website-copy.md` | Copies of the repo's website brief and copy document, uploaded for the Claude Design agent                                                                                                     | Mirror of `docs/specs/` in this repo (PR #148); the repo copy is the source of truth                                                       |
| `uploads/2026-10-15-meeting-threads-memory-ui-brief.md`                                      | Copy of the threads UI brief                                                                                                                                                                   | Mirror; the repo copy is the source of truth                                                                                               |

Not prototyped yet: S1 Home as "resume work" and S5 the live call panel with notes (brief §5).

## Colour decision for the product prototypes (2026-10-15)

The owner judged the first Onboarding v2 render "too much purple, it loses seriousness" and asked for the design-system tokens. Applied to `Yui Onboarding v2.dc.html`:

- Violet (`--accent-primary`, `#6C2BFF`) carries only the primary button, the current-stage badge, the selected radio dot and focus. No violet or fuchsia page glows, no violet-tinted selected cards, no glow shadows.
- Every other colour is a design-system token in its dark scope (`data-theme="dark"` with `tokens/expressive.css`): `--surface-*`, `--border-*`, `--text-*`, status tokens on their quiet tints. Two derived values are declared once with a comment: the selected-card border and the page background outside the theme scope.
- **The shell stays dark** even though the design-system readme says product UI is pure white and the dark scope is for marketing moments. Reason: the shipped desktop app, the Yui Meetings prototypes and the owner's acceptance all assume the dark shell. Flipping to light is a one-line change (`data-theme="light"` plus the body background) because nothing is hardcoded.
- `Yui Meetings.dc.html` and `Yui Meetings 2.dc.html` still use the earlier palette; apply the same treatment before their screens are implemented.

For the landing, the same rule holds: violet is the accent, never the page background; no perpetual effects (website brief, "Visual direction and placement").
