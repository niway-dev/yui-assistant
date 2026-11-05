# ADR 0074 — Capture invisibility is verified per provider before a release

- **Status:** proposed (2026-10-21, design PR for #233). Partly implemented 2026-10-27: the
  evidence file exists, with the recorded Google Meet runs and the owner's attested runs, and the
  landing's verified list reads it, showing a provider only once its recording is linked
  (decisions 13 and 16; see Amendment). No probe extended, no matrix run, no
  release check. Amended 2026-11-05: nine required scenarios for the states the
  current probes and matrix do not cover (see the 2026-11-05 Amendment). Spec:
  [`docs/specs/2026-10-21-capture-invisibility-audit-design.md`](../specs/2026-10-21-capture-invisibility-audit-design.md).
- **Date:** 2026-10-21
- **Reuses:** [ADR 0021](0021-local-first-verification-with-cloud-release-gates.md) (decision 1,
  the release boundary is the gate; decision 3, iteration is verified locally) — not amended.
  [ADR 0066](0066-visible-in-screen-share-is-a-product-mode.md) and
  [ADR 0008](0008-debug-capture-visibility-toggle.md) (the mode is off in every run; the in-window
  indicator is the proof) — not amended.
- **Beside:** [ADR 0062](0062-core-e2e-before-signing.md) — not amended. The probes do not join
  the release runner's E2E step; a GitHub macOS runner cannot grant Screen Recording.
- **Related:** [ADR 0073](0073-no-native-popups-in-the-renderer.md) (native popups as negative
  controls); [ADR 0003](0003-overlay-stack-and-electron-pin.md) (the Electron pin this ADR's
  first probe may reopen).
- **Applies to:** `apps/desktop/e2e/overlay-acceptance/`, `apps/desktop/src/main/windows/load-renderer.ts`
  and `window-router.ts` (marker mode), a new `docs/evidence/capture-invisibility.json`, the
  release workflow's `verify` tier, and the landing's future provider claim.

## Context

`docs/execution-plan.md` N4: "The overlay must be capture-excluded, and it must be tested. Never
accepted on code review alone." Phase 2's exit criteria ask for evidence per OS and Electron
version. What exists:

- One human verification, 2026-09-03: a real Google Meet call shared while the overlay sat on top;
  the call screenshots show nothing, a phone photo shows the overlay (ADR-0008 context). The share
  mode is not recorded. Electron 44.1.1, the version still pinned.
- `apps/desktop/e2e/overlay-acceptance/`: a separate-process `desktopCapturer` capture of the
  primary display, with the widget replaced by a solid-colour `data:` page
  (`OVERLAY_ACCEPTANCE_MARKER_COLOR`, `load-renderer.ts`) and the main window and panel kept hidden
  (`window-router.ts` `widgetOnly`). Its steps 2 and 3 need the Screen Recording permission and an
  interactive session, so it never runs in CI. It tests one window, one capture path, and not the
  app's real UI.
- `apps/desktop/docs/overlay-acceptance-checklist.md`: a manual checklist with no provider and no
  recorded result.

Two public reports contradict the assumption behind all of it. Electron maintainers state that
macOS 15+ ScreenCaptureKit ignores `setContentProtection` (electron/electron#48258, closed not
planned; a reporter saw protected windows in Tencent Meeting and in native macOS recording on
Electron 37/38). An Apple forum thread reports inconsistent `NSWindowSharingNone` behaviour with
ScreenCaptureKit, with QuickTime capturing a window it should not (FB21115847, unresolved). An
unverified Electron change reportedly hides protected windows during ScreenCaptureKit capture but
only for windows protected before the stream starts; the rail popover is created on first menu
open, mid-call. The owner's machine runs macOS 26. It is therefore unknown whether the Phase 2 pass
reflects Electron 44.1.1 on this OS, or the share mode Meet used that day.

The landing wants to say which providers Yui was checked against, with a date. No public
verification method for this was found (unverified). A claim without a run behind it is exactly what N4
forbids.

## Decision

**Two layers, and a claim that is derived from them.**

### (a) Automated local probes

`apps/desktop/e2e/overlay-acceptance/` is extended, keeping its four Phase 2 steps and both
preflights (Screen Recording granted; a plain window reaches the captured display).

1. **The real UI with a marker.** With `OVERLAY_ACCEPTANCE_MARKER_COLOR` set, every surface
   renders the app plus a small block (`data-testid="capture-marker"`) in that colour. The `data:`
   stand-in page and the `data:`-URL lookups in `helpers.ts` go; windows are found by `?surface=`.
2. **Every window.** Rail (slim and expanded), panel, rail popover (opened through the rail's own
   IPC), main window on Settings (through `showBase`). `widgetOnly` becomes a per-test choice.
3. **Three capture paths**, each a separate process: `screencapture -x -D <display>` (ScreenCaptureKit
   on macOS 15+; stands for native apps and macOS recording); `desktopCapturer`
   (`capture-probe.cjs`, unchanged); `getDisplayMedia` in a real Chrome launched by Playwright with
   an auto-selected source, a frame drawn to a canvas and saved (stands for Meet, CoderPad,
   HackerRank and any browser share). The Chrome stream stays open while the popover is opened and
   the panel re-shown, then a frame is taken: the "window created after the stream started" case.
4. **Sequences per window and path:** baseline; after hide/restore; with click-through on; with the
   main window's OS material on and after switching it; on the display the rail is on when there
   are several.
5. **Negative controls** from an e2e-only fixture window: a hovered `title` tooltip, an opened
   native `<select>`, a `Menu.popup()`. Recorded, not asserted (ADR-0073 decision 6).
6. **The mode is off, and proven off.** Before every capture the test reads
   `overlay:get-capture-visibility` and requires `visible: false`. A positive control sets the mode
   on through `overlay:set-capture-visible` and requires the in-window "Visible in screen share"
   strip in the capture, on the same path. This replaces the dev-only control build as the control
   for packaged builds; step 3's control build stays for dev builds.
7. **The first run is the ScreenCaptureKit check**: `screencapture` against the rail and the
   panel on macOS 26 with Electron 44.1.1, full display, before anything else is built on top. Its
   result is recorded whatever it is.
8. **Never in CI.** `bun run test:e2e:overlay`, from the owner's interactive session, every desktop
   release. Its JSON report is appended to the evidence file as automated rows.

### (b) A manual per-provider matrix as a release gate

9. **Providers:** Zoom, Microsoft Teams, Google Meet, Webex, Lark, CoderPad, HackerRank. Amazon
   Chime: verify; drop the row if its reported end of service (2026-02-20) is confirmed. Free tiers
   where no account exists. A macOS native screen recording (Cmd+Shift+5) is a control row outside
   the provider list, proposed, not required.
10. **Share modes:** full screen and window for every provider; browser tab where the provider
    runs in a browser (Meet, CoderPad, HackerRank). Each mode is its own row.
11. **Platforms:** macOS 26 (the owner's machine) now; macOS 15 if a machine is available, else the
    claim says "tested on macOS 26". Windows is pending: `WDA_EXCLUDEFROMCAPTURE` on Windows 10
    2004+, with known Electron issues around transparent click-through windows
    (electron/electron#47834) and `hide()` clearing protection (electron/electron#45844); no
    Windows row exists until a machine runs it.
12. **The run:** packaged build, mode off, marker visible; share; open the rail's microphone menu,
    toggle the panel, hide and restore the rail, open Settings; then turn the mode on for the
    positive control. The other side of the call records. The recording is the evidence.
13. **The evidence file:** `docs/evidence/capture-invisibility.json`, one row per run with
    `provider`, `client` (app or browser and version), `shareMode`, `os`, `electron`, `appVersion`,
    `date`, `result` (`pass` | `fail` | `not-run`), `positiveControl`, `recording` (link),
    `notes`. Rows are appended, never edited; the newest row per provider, share mode, OS and
    Electron version counts. A row cannot pass unless its positive control passed.
14. **Cadence:** probes every desktop release; the matrix every desktop release and whenever
    Electron or macOS changes.
15. **The gate:** the release workflow's `verify` tier (ADR-0021 decision 1) runs a check that, for
    every provider the landing claims, a passing row exists for each claimed share mode on the
    shipping Electron version. A missing or failing row fails the check. The human run cannot run
    on the runner; the check that it happened can.

### (c) The public claim

16. A provider is "Verified" only when its rows passed on the shipping Electron version. The share
    modes, the OS and the date in the claim come from the evidence file, never from copy. A
    provider without a passing row is "not verified" or absent, never verified. CoderPad and
    HackerRank are claimed for their screen share only, not their proctoring or monitoring.

## Alternatives rejected

- **Manual only.** The Phase 2 state. It does not catch a regression between releases, and it is
  the only layer that costs owner time, so it gets skipped under pressure.
- **Bots joining real calls** to automate the matrix. Brittle, needs accounts per provider, and
  against several providers' terms of service.
- **Run the probes on the GitHub macOS runner**, in ADR-0062's E2E step. The runner has no Screen
  Recording grant and no interactive session; Phase 2's addendum records that even a local
  automated agent session failed the preflights. The runner checks the evidence instead.
- **Trust `setContentProtection` and code review.** N4 forbids it, and electron/electron#48258
  says the call may do nothing on the owner's OS.
- **Claim "invisible everywhere"** without a matrix. The landing then makes the
  promise this repository refuses to accept on review alone.
- **A hand-written claim with a date.** It drifts. The claim is derived from the file.

## Consequences

- A release costs an interactive session on the owner's Mac: the probe run plus about twenty
  matrix rows (seven or eight providers by two or three modes). Accounts are needed for each
  provider; some free tiers limit call length or screen share.
- A provider that fails loses its claim. Whether the release still ships is the owner's call,
  recorded in the release PR, until the first matrix shows how often it happens.
- If the first probe shows ScreenCaptureKit ignores protection on macOS 26 with Electron 44.1.1,
  nothing here is wasted, but the matrix is moot until a separate decision is made (see "What
  would reopen this").
- `docs/evidence/` is a new documentation place: evidence rows, machine-readable, beside specs,
  ADRs and plans. CLAUDE.md's "one place per doc type" list grows by one line in the implementing
  PR.
- `apps/desktop/docs/overlay-acceptance-checklist.md` becomes the matrix procedure and links the
  evidence file; `desktop/flow/live-session.mdx` names the marker mode where it describes the
  harness.
- The landing grid is not built by this ADR. When it is, it reads the file at build time.

## Non-goals

- Windows and Linux runs this round (Windows pending; Linux cannot hide, ADR-0066).
- CoderPad's and HackerRank's proctoring or monitoring channels.
- Bots, or any automation that joins a real provider call.
- A guarantee against a phone photo of the screen, or against audio.
- Building the landing's provider grid; only the file it will read is decided.
- Changing ADR-0062's release E2E step or ADR-0021's tiers.

## What would reopen this

- **The first probe fails:** `screencapture` on macOS 26 captures a protected window with Electron
  44.1.1. That reopens ADR-0003's pin and the product's macOS approach (an Electron version carrying
  the reported hide-during-capture change, a native `NSWindow.sharingType` path, or a different
  promise). It is decided in its own ADR, not by amending this one.
- Electron or macOS changes (the matrix re-runs by decision 14; a change in what either does with
  protection reopens the capture-path list).
- A provider changes its capture technology, or a new provider matters to users.
- A second machine or person can run the matrix: the gate can then require two runs, or macOS 15.
- The matrix costs more than the release cadence allows: fewer rows per release, with the claim
  narrowing to match.
- Chime is confirmed shut down: its row is removed.

## Amendment (2026-10-27)

The landing's verified list was built before the probes and the matrix, from the Claude Design
file "Web 1 Home v2". Facts that changed:

- `docs/evidence/capture-invisibility.json` exists. It holds the Phase 2 Meet run of 2026-09-03,
  the owner's live Meet run of 2026-10-21 (macOS 26, Electron 44.1.1), and one row per provider in
  decision 9's list (Amazon Chime excluded) from the owner's attestation of 2026-10-27 that Yui
  stayed hidden on each. None of them recorded the share mode, the run date of the attested runs,
  or the positive control (`"unrecorded"` / `"not-run"`), and none has a recording.
- The landing (`apps/web/src/components/landing/capture-evidence.ts`) reads the file at build
  time and shows a provider only when its newest row's `result` is `pass` **and** it has an https
  `recording` (a YouTube video of the run); the card opens that video. A passing row without a
  recording stays hidden. On 2026-10-27 no row has one, so the list is not rendered: adding a
  provider's video URL to its row is what publishes it.
- **Departure from decision 13.** Decision 13 says a row cannot pass without a passing positive
  control; every row is `pass` without one. The owner accepted this on 2026-10-27 (PR 313) on the
  condition that nothing is public until each provider's recording exists, so a visitor can watch
  the test the card claims. Recording each run with the "Visible in screen share" control turned
  on once closes the gap.
- The landing does not check the shipping Electron version (decision 15's release check is not
  built), and it does not scope the claim by share mode.
- **Third-party statements withdrawn.** Three sentences outside the Decision section (Context,
  Alternatives rejected, References) said things about unnamed or named competitors that no source
  in this repository supports. They were reworded: the Context line now says only that no public
  verification method was found; the rejected alternative no longer says what competitors do; the
  reference to a second-hand statement about a named company was removed. This is a correction of
  claims about third parties made before the repository became public, not a change of decision.

## Amendment (2026-11-05, probe scenarios)

Decisions 2 to 12 cover the rail and the panel in a call, the popovers and Settings in the probes,
and the matrix's share modes. On 2026-11-05 the owner's recordings showed leaks outside that set: a
window shadow around the hidden main window (a Kaipu recording), and states no probe or row
named (the menu bar, the accent popover, the save dialog, a Windows build the matrix never ran).
These nine scenarios are now **required**. Each one needs a probe in section (a), where the state
can be driven from the app, or a manual matrix row in section (b), where it cannot. A release run
records each scenario; a recording that shows what the "Must not appear" column names is a fail.

Status is as of 2026-11-05. "Fixed on main, not verified live" means the code is merged and no
recording has checked it. "Fix in progress" and "decision pending" rows are recorded now so that
the next run tests them; they fail until their owner lands.

| #   | Scenario (what to do)                                                                                                       | Must not appear in a recording                                                                                                                                               | Layer                                                                                                            | Owner                                                                                                                        | Status 2026-11-05                                                                                   |
| --- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 1   | Main (base) window open while capture-hidden, OS material on                                                                | The window shadow, drawn as a shadowed empty rectangle. A faint tinted rectangle is the `under-window` backdrop leaking; if seen, it reopens ADR-0066's ghost-glass decision | (a): `screencapture` and `desktopCapturer` on the main window; a person reads the PNG until a pixel check exists | ADR-0066 amendment 2026-11-05 (no OS shadow while hidden); PR #337                                                           | Fixed on main by #337; not verified live. The faint-rectangle question is open                      |
| 2   | Panel open beside the rail, capture-hidden                                                                                  | The panel's shadow; the same faint rectangle as row 1                                                                                                                        | (a), as row 1                                                                                                    | ADR-0066 amendment 2026-11-05; PR #337                                                                                       | Fixed on main by #337; not verified live                                                            |
| 3   | Rail menu popover (microphone or display menu) open, capture-hidden                                                         | The popover's shadow (as row 2). The macOS menu bar showing Yui's app name, which means an overlay window activated the app                                                  | Shadow: (a). Menu bar: (b), a glance at the top strip of the capture (ADR-0079 asks for it too)                  | Shadow: ADR-0066 amendment; PR #337. Menu bar: fix in progress (overlay windows must not activate the app); no owner ADR yet | Shadow fixed by #337. Menu bar: fix in progress                                                     |
| 4   | Base window focused during a share (click into the main window so Yui is the active app)                                    | Nothing is forbidden yet. The row records the menu bar name the recording shows                                                                                              | (b)                                                                                                              | ADR-0028 (`productName` `Yui`); the name shown is the owner's call                                                           | Decision pending on the name shown in the menu bar                                                  |
| 5   | Capture-hidden with no session started: the Dock icon, the Cmd+Tab entry and the tray icon are listed                       | During a session, none of the three (ADR-0079). Before a session: no rule is written yet                                                                                     | (b)                                                                                                              | ADR-0079 (presence tied to the session); the pre-session rule is open                                                        | Decision pending for the time before a session. ADR-0079 is implemented on its branch, not verified |
| 6   | Typing in the Ask box or the notes during a call: hold a letter key for the accent popover; type through an IME             | The macOS press-and-hold accent popover. The IME candidate window is a known residual that cannot be suppressed: record it, do not fail on it                                | (b)                                                                                                              | ADR-0073 (amendment in progress for the accent popover)                                                                      | Accent popover: fix in progress. IME candidate window: accepted residual                            |
| 7   | Export the call audio during a session, so the native save dialog opens                                                     | The save dialog. It is an OS window with no protection, and ADR-0073 covers only renderer popups                                                                             | (b)                                                                                                              | ADR-0073 (amendment in progress)                                                                                             | Fix in progress                                                                                     |
| 8   | Windows 10 before build 19041 (2004), capture-hidden on: the app must report "cannot hide"                                  | A black rectangle in a capture while the app reports hidden. `WDA_EXCLUDEFROMCAPTURE` is unavailable there, so the app must not claim hidden                                 | (b); no Windows machine has run the matrix                                                                       | ADR-0066 amendment (fix in progress)                                                                                         | Fix in progress. Windows has never been run through the matrix                                      |
| 9   | Move the pointer over the rail, panel, main window and popover while hidden; try to drag selected text; hover a resize edge | Any cursor other than the arrow, and a drag ghost. The OS draws both, so the share captures them                                                                             | (b)                                                                                                              | ADR-0080; issue #279 (fixed in PR #281)                                                                                      | Enforced on main by #281; the viewer side of a share is not verified                                |

What this amendment does not change:

- The evidence file. No row names these scenarios, and the existing rows (2026-09-03,
  2026-10-21, 2026-10-27) were not run against them. The landing's verified list therefore makes
  no claim about these states. Results are recorded as appended rows under decision 13; the
  scenario names live in this ADR, and the file's schema is unchanged.
- Decisions 1 to 16. Row 1's faint-rectangle question is the one open item that could reopen
  another decision: ADR-0066's ghost-glass decision, as that ADR's 2026-11-05 amendment says.

## References

- [Sourced] https://github.com/electron/electron/issues/48258 — ScreenCaptureKit ignores
  `setContentProtection` on macOS 15+; closed not planned.
- [Sourced] https://developer.apple.com/forums/thread/808016 — inconsistent `NSWindowSharingNone`
  with ScreenCaptureKit; QuickTime captured it; FB21115847 unresolved.
- [Unverified] An Electron commit "hide content protected windows during screen capture with
  ScreenCaptureKit", reportedly only for windows protected before the stream starts; release not
  confirmed.
- [Sourced] https://github.com/electron/electron/issues/45971 — a native app menu captured by Google
  Meet in Chrome while the protected window was hidden; closed as an OS limitation.
- [Sourced] https://github.com/electron/electron/issues/47834 and
  https://github.com/electron/electron/issues/45844 — Windows: transparent plus
  `setIgnoreMouseEvents` windows, and `hide()` clearing protection.
- [Unverified] No public verification method for this was found. An earlier version of this line
  quoted a second-hand third-party statement; it was withdrawn (see Amendment 2026-10-27).
