# Capture invisibility audit — design

> 2026-10-27: unsourced third-party claims withdrawn before publication; dated, sourced price points kept.

> **Scenarios extended (2026-11-05).** The required scenario list is extended by ADR-0074's
> 2026-11-05 amendment (nine states the probes and matrix did not cover: window shadows, the menu
> bar, the accent popover, the save dialog, pre-session hidden mode, a Windows build before 19041,
> the cursor). The body below stays as designed; read the amendment for those rows.
>
> **Partly shipped (2026-10-27).** The evidence file and the landing's verified list exist, ahead
> of the probes and the matrix; see ADR-0074's 2026-10-27 amendment for how they depart from its
> decision 13 (no pass without a passing positive control).
>
> **Status:** draft (design PR), Refs #233. Nothing below is on `main`: no probe, no lint rule,
> no evidence file and no landing change exist yet. The Phase 2 pass of 2026-09-03 (one Google
> Meet call, macOS, Electron 44.1.1) is the only live verification the product has.

## Summary (one minute)

Yui's promise is that its windows never appear in a screen share, and the execution plan's N4
says that promise is never accepted on code review alone. Today it rests on one human-verified
Google Meet call and an automated harness that captures a solid-colour stand-in page through
`desktopCapturer` only. Two public reports say macOS 15+ ScreenCaptureKit can ignore
`setContentProtection`, and the owner's machine runs macOS 26, so it is unknown whether the Phase 2
pass depended on the share mode. This design makes the promise testable in two layers: automated
local probes that capture the real UI, every window and three capture paths (ScreenCaptureKit via
`screencapture`, `desktopCapturer`, and `getDisplayMedia` in a real Chrome), with native popups as
negative controls; and a manual per-provider matrix run before each desktop release and recorded in
an evidence file, from which any public "Verified" claim is derived. Because a native tooltip,
`<select>` popup or menu is an OS window of its own that no `setContentProtection` call covers, the
renderer stops drawing them and uses in-DOM replacements, enforced by lint. The first probe run
answers the ScreenCaptureKit question before anything else; if protection does not hold there,
the problem is the product on macOS, not popups, and that is a separate decision.

| #   | Decision                                                                                                                                                                                                                         | Why                                                                                                                                                                   | ADR                              |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| 1   | Verification has two layers: automated local probes, and a manual per-provider matrix that gates each desktop release                                                                                                            | Probes catch regressions cheaply on every release; only a real provider proves the claim people rely on                                                               | 0074 (new)                       |
| 2   | The probes extend `apps/desktop/e2e/overlay-acceptance/`: the real UI with a marker element, every window (rail, panel, rail popover, main/Settings), three capture paths                                                        | The harness today captures a `data:` stand-in page, one window, through `desktopCapturer` only; browser providers capture through `getDisplayMedia`, apps through SCK | 0074 (new)                       |
| 3   | The first probe run is the ScreenCaptureKit check on macOS 26 with Electron 44.1.1, per share mode (full screen, window)                                                                                                         | The one unknown that changes everything else; two public reports say SCK ignores protection on macOS 15+                                                              | — (its outcome may reopen 0003)  |
| 4   | The renderer draws no OS-native popup: no `title` tooltips on DOM elements, no native `<select>`/`<datalist>`/date/color pickers, no native context menus; in-DOM `Tooltip` and `Select` replace them; lint enforces it          | A native popup is its own OS window with no protection; the rail menus already became protected windows for this reason                                               | 0073 (new)                       |
| 5   | A native tooltip, a native `<select>` popup and a native menu are negative controls in the probes, shown from an e2e-only fixture                                                                                                | Turns the inference "native popups leak" into a recorded fact either way                                                                                              | 0073 (new)                       |
| 6   | Every probe and every matrix row runs with "Visible in screen share" off; a positive control turns it on and must show the in-window "Visible in screen share" strip in the same capture path                                    | The strip is painted inside the windows, so it is the proof of what the mode was during the capture (ADR-0008 guardrail 2, ADR-0066 decision 2)                       | reuses 0066 and 0008             |
| 7   | The matrix: Zoom, Microsoft Teams, Google Meet, Webex, Lark, CoderPad, HackerRank; Amazon Chime "verify; drop if shut down"; full-screen and window share, plus browser tab where it applies; free tiers where no account exists | The providers people share from; Chime's end of service is reported, not confirmed                                                                                    | 0074 (new)                       |
| 8   | Each row is recorded in a machine-readable evidence file: provider, app/browser version, share mode, macOS version, Electron version, app version, date, result, recording link, positive-control result                         | A claim must point at the run that backs it; the landing must be able to read it                                                                                      | 0074 (new)                       |
| 9   | A public "Verified" claim exists only for a provider whose rows passed on the shipping Electron version; the date and share modes in the claim come from the evidence file; wording is scoped to the OS tested                   | No claim beyond the evidence                                                                                                                                          | 0074 (new)                       |
| 10  | Cadence: probes every desktop release; matrix every desktop release and whenever Electron or macOS changes. macOS 26 now, macOS 15 if a machine is available (else the claim says "tested on macOS 26"); Windows pending         | The two inputs that change capture behaviour are the OS and Electron                                                                                                  | 0074 (new); reuses 0021 and 0062 |
| 11  | CoderPad and HackerRank are claimed for their screen share (browser `getDisplayMedia`) only, never for their proctoring or monitoring                                                                                            | Proctoring uses other channels (webcam, tab focus, keystrokes); Yui makes no claim there                                                                              | 0074 (new)                       |

## Open questions

1. **Answered for Google Meet on macOS 26 (2026-10-21, owner, live).** With Electron 44.1.1, every
   Yui window and the rail popover stayed hidden in a Meet screen share watched from a second Mac;
   a recording of the screen also hid them. Native `title` tooltips and the native `<select>`
   picker appeared every time (ADR-0073 is now accepted on this evidence). Still open: the share
   mode of that run, and every other provider. Original question: **Does Electron 44.1.1's
   `setContentProtection` hold under ScreenCaptureKit on macOS 26, and did the Phase 2 Meet pass
   depend on the share mode?** Unknown before this run. The 2026-09-03 evidence does not
   record whether Meet shared the full screen, a window or a tab. Decision 3 answers this first.
   If protection fails there, the problem is the whole product on macOS, not popups; that is a
   separate decision (an Electron upgrade carrying the reported hide-during-capture change, a
   native `NSWindow.sharingType` path, or a change of promise) and would reopen ADR-0003's pin.
2. Is a window created **after** a share stream started still excluded? The rail popover window
   is created on first menu open (`rail-popover-controller.ts`, `ensureHost`) and protected right
   after construction, which is during a call. The panel and the main window are re-shown mid-call
   too. The unverified Electron commit says protection may only apply to windows protected before
   the stream starts.
3. Does the main window's OS material (`vibrancy` while hidden, ADR-0066 decision 3) change what
   ScreenCaptureKit captures? ADR-0066 already lists this as "not verified live".
4. Can Playwright drive a real Chrome share with a chosen source (`--auto-select-desktop-capture-source`
   for a screen, the tab variant for a tab) on macOS with Screen Recording granted, without a
   picker? To be confirmed in implementation; if not, the `getDisplayMedia` path becomes a manual
   row in the matrix instead of a probe.
5. Which lint mechanism: oxlint 1.34 as configured (`.oxlintrc.json`) has no custom rule in use.
   An oxlint JS plugin if the pinned version supports one, else a script in `bun run verify`.
   Decided at implementation; the rule's text is fixed in ADR-0073.
6. Where do recordings live (the `recording` link target), and is a macOS 15 machine available
   this round?
7. Amazon Chime: reportedly announced end of service 2026-02-20. Verify before the first matrix
   run; drop the row if it is shut down.
8. Does a provider's failing row block the release or only its claim? This spec removes the claim;
   whether to ship is the owner's call per release, recorded in the release PR. To be revisited
   after the first matrix.

## Out of scope

- Building the landing's provider grid ("Verified", "Checked N days ago", "Open one to watch that
  test yourself"). It is a proposal; only the evidence format that must feed it is decided here.
- Windows and Linux runs. Windows is a pending section in ADR-0074 (known Electron issues are
  listed under References); Linux cannot hide at all (ADR-0066).
- Bots joining real calls to automate the matrix.
- CoderPad's and HackerRank's proctoring or monitoring (decision 11).
- Main-process native UI: the tray context menu (`main/tray.ts`), OS permission dialogs,
  `dialog.showMessageBox`. They are OS-owned and opened by the owner on purpose; ADR-0073 covers
  the renderer only. The tray menu is listed as a probe candidate, not a product change.
- A guarantee against a phone photo of the screen, or against audio.
- Running the probes on a GitHub runner (no Screen Recording grant, no interactive session; the
  Phase 2 addendum in `docs/execution-plan.md` records this).

## Failures this must protect against

Concrete and testable; each becomes a probe step or a matrix row.

1. A protected Yui window appears in a full-display ScreenCaptureKit capture
   (`screencapture -x` on macOS 26).
2. A protected Yui window appears in a provider's full-screen share while absent from its window
   share, or the reverse. Each share mode is a row of its own.
3. A protected Yui window appears in a browser `getDisplayMedia` share (screen, window or tab).
4. A window created or re-shown after the share started (rail popover, panel toggled, main window
   via `showBase`) is captured although windows that existed before are not.
5. A native tooltip from a `title` attribute, a native `<select>` popup or a native menu shows in
   the capture while its parent window does not.
6. Protection is lost after a `hide()`/`showInactive()` cycle (the rail's hide/restore).
7. Protection is lost while click-through is on (`setIgnoreMouseEvents` over a transparent
   window; a known Windows issue, untested on macOS).
8. Protection is lost while the main window's OS material is on or after it is switched at runtime.
9. "Visible in screen share" was on during a run that is recorded as a pass. The in-window strip
   must be absent in every pass capture and present in the positive control.
10. A probe passes for the wrong reason: the window never reached the captured display. The
    existing capture-pipeline sanity preflight stays mandatory.
11. The overlay sits on a display other than the one captured. Multi-display runs capture the
    display the rail is on.
12. Claim drift: the landing says "Verified" for a provider with no passing row, a row from an
    older Electron version, a different OS, or a share mode that was not run.
13. A native macOS screen recording (Screenshot app, Cmd+Shift+5, QuickTime) captures a window
    that a provider does not. Proposed as a control row of the matrix, outside the owner's
    provider list.

---

## Detail

### What exists today

- Every window calls `setContentProtection` immediately after construction: the rail
  (`overlay-window.ts`), the panel (`panel-window.ts`), the main window (`main-window.ts`) and the
  rail popover (`rail-popover-controller.ts`, applied in `ensureHost`). `resolveContentProtection`
  combines the build gate (`content-protection-gate.ts`, ADR-0002's control build) with the
  "Visible in screen share" request (ADR-0008, ADR-0066).
- `apps/desktop/e2e/overlay-acceptance/` is the Phase 2 harness. `launchOverlayApp` sets
  `OVERLAY_ACCEPTANCE_MARKER_COLOR`; `load-renderer.ts` then loads a solid-colour `data:` page on
  the widget surface instead of the app, and `window-router.ts`'s `widgetOnly` keeps the main
  window and the panel hidden. `capture-probe.cjs` is a separate Electron process that captures
  the primary display through `desktopCapturer` and writes a PNG; `pngContainsColor` scans for the
  marker. Steps 2 and 3 (protected: marker absent; control build: marker present) are gated on the
  Screen Recording permission and on a capture-pipeline sanity preflight. It is not in CI, by
  design.
- `apps/desktop/docs/overlay-acceptance-checklist.md` is the manual checklist; it names no
  provider and records no result.
- The renderer draws native popups in 25 places: `title` attributes on DOM elements in nine files
  (`widget.tsx` 14, `ask-panel.tsx` 4 through `Button`, which spreads its props onto `<button>`,
  and one each in `panel.tsx`, `home-page.tsx`, `llm-download-panel.tsx`, `source-badges.tsx`,
  `answer-markdown.tsx`, `api-key-row.tsx`, `share-visibility-indicator.tsx`), plus one native
  `Select` component (`ui/select.tsx`) used by `readiness-stage.tsx`, `answers-step.tsx` and
  `settings-page.tsx`. About thirty other `title=` occurrences are component props (`Card`,
  `Notice`, `ConfirmDialog`, `ReadyRow`, `WhereCard`) and render as headings, not tooltips. There
  are no `<datalist>`, date or colour inputs and no native context menu in the renderer. The rail's
  microphone and display menus are already protected windows because "a native menu is not
  capture-protected" (`desktop/flow/live-session.mdx`).
- The landing says "Your invisible AI companion." and names no provider.

### The automated probes (decision 2)

Extending the existing suite, not replacing it. The four Phase 2 steps and both preflights stay.

**Marker.** With `OVERLAY_ACCEPTANCE_MARKER_COLOR` set, every surface renders the real UI plus a
small block (`data-testid="capture-marker"`) filled with that colour, instead of the widget loading
a `data:` page. Helpers then find windows by `?surface=` only; the `data:`-URL fallbacks go. The
marker is also what a human looks for in a matrix recording.

**Windows.** Rail (slim and expanded), panel, rail popover (opened through the same IPC the rail
uses), and the main window on Settings (shown through `showBase`). `widgetOnly` becomes a per-test
choice rather than the only mode.

**Capture paths.** Each is a separate process, as today:

| Path                    | How                                                                                                                              | What it stands for                                         |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `screencapture -x -D n` | The macOS CLI; ScreenCaptureKit on macOS 15+                                                                                     | Native apps (Zoom, Teams, Webex, Lark) and macOS recording |
| `desktopCapturer`       | `capture-probe.cjs`, unchanged                                                                                                   | Electron-based capture; the Phase 2 baseline               |
| `getDisplayMedia`       | A real Chrome launched by Playwright (`channel: "chrome"`) with an auto-selected source; a frame drawn to a canvas, saved as PNG | Meet, CoderPad, HackerRank and any browser share           |

The `getDisplayMedia` path is a stream, so it can test failure 4: start the stream, then open the
popover and re-show the panel, then grab the frame.

**Sequences.** For each window and path: baseline; after hide/restore; with click-through on; with
the main window's material on and after switching it. Then the negative controls (decision 5) from
an e2e-only fixture window, never from the renderer: a hovered `title` tooltip, an opened native
`<select>`, a `Menu.popup()`. Their result is recorded, not asserted: a leak confirms ADR-0073's
premise; no leak is a fact that reopens it.

**Controls.** Before every capture the test reads `overlay:get-capture-visibility` and requires
`visible: false`. A positive control sets `overlay:set-capture-visible` on and requires the
"Visible in screen share" strip in the capture; this works in a packaged build, where the dev-only
control build does not exist. The dev control build keeps its step 3.

**Output.** One JSON report per run, in the same shape as the evidence rows, plus the PNGs under
`e2e/overlay-acceptance/output/`.

### The manual matrix and the evidence file (decisions 7 to 10)

Run from the owner's interactive session with a packaged build, "Visible in screen share" off,
the marker visible on the rail and the panel. For each provider and share mode: start the share,
open the rail's microphone menu, toggle the panel, hide and restore the rail, open Settings, then
turn the mode on for the positive control. The other side of the call records; the recording is
the evidence.

One file, `docs/evidence/capture-invisibility.json`, with one row per run:

```json
{
  "provider": "google-meet",
  "client": "Chrome 1xx.x / Meet web",
  "shareMode": "screen",
  "os": "macOS 26.6.2",
  "electron": "44.1.1",
  "appVersion": "0.x.y",
  "date": "2026-10-28",
  "result": "pass",
  "positiveControl": "pass",
  "recording": "https://…",
  "notes": ""
}
```

`result` is `pass`, `fail` or `not-run`; a row with `positiveControl` other than `pass` cannot be
a `pass`. Rows are appended, never edited; the newest row per provider, share mode, OS and
Electron version is the one that counts. Automated runs append rows with `provider: "probe"` and
the path as `client`.

The release check reads this file: for every provider the landing claims, a passing row for each
claimed share mode on the shipping Electron version. Cheap, Linux, runs in the same `verify` tier
ADR-0021 puts at the release boundary; the human run itself cannot run there.

### The public claim (decision 9)

Derived, never typed: provider, the share modes whose rows passed, the OS tested, the newest
passing date. Example wording: "Google Meet — verified on macOS 26, full screen and window share,
checked 12 days ago". A provider with a failing or missing row is listed as "not verified" or not
listed at all; never as verified. The landing grid is out of scope here; the first deliverable is
the file and the check.

### Owner-approved defaults recorded

- Testing approach: automated probes plus a manual provider matrix as the release gate. Rejected:
  manual only; bots joining real calls (brittle, needs accounts, provider terms of service).
- Native popups: in-DOM Tooltip, in-DOM Select, lint, ADR-0073.
- Landing claim: a provider is "Verified" only after its matrix row passes; date and share mode
  from the evidence file; scoped wording. The grid is a later step.
- Providers, share modes, free tiers, macOS versions and cadence as in the table.

### Relation to existing decisions

- **ADR-0021** (local-first verification, the release boundary is the gate): reused. The probes
  are a local tier; the evidence check is a release-boundary check. Not amended.
- **ADR-0062** (core E2E before signing): not amended. The probes do not join the release runner's
  E2E step; a GitHub macOS runner cannot grant Screen Recording.
- **ADR-0066 / ADR-0008**: reused. The mode must be off in every run; its in-window indicator is
  the proof.
- **ADR-0003** (Electron pin 44.1.1): not changed by this spec. Open question 1's outcome may
  reopen it.
- **`docs/execution-plan.md` N4 and Phase 2**: this is the "tested" N4 asks for, per provider.
  Phase 2's status text stays as written; a passing matrix is new evidence, not a rewrite.

### References

- [Sourced] Electron issue 48258 — maintainers state macOS 15+ ScreenCaptureKit ignores
  `setContentProtection`; closed not planned; reporter saw protected windows in Tencent Meeting and
  native macOS recording on Electron 37/38: https://github.com/electron/electron/issues/48258
- [Sourced] Apple Developer Forums thread 808016 — inconsistent `NSWindowSharingNone` behaviour
  with ScreenCaptureKit; QuickTime captured it; FB21115847 unresolved:
  https://developer.apple.com/forums/thread/808016
- [Unverified] An Electron commit "hide content protected windows during screen capture with
  ScreenCaptureKit" reportedly works only for windows protected before the stream starts; release
  not confirmed.
- [Sourced] Electron issue 45971 — a native app menu captured by Google Meet in Chrome while the
  protected window was hidden (macOS 15.3.1, Electron 35); closed as an OS limitation:
  https://github.com/electron/electron/issues/45971
- [Inference] Native tooltips and `<select>` popups are likely separate OS windows without
  protection; no direct test found. Decision 5 turns this into a measurement.
- [Sourced] Windows: `WDA_EXCLUDEFROMCAPTURE` on Windows 10 2004+; Electron bugs with transparent
  plus `setIgnoreMouseEvents` windows on some builds:
  https://github.com/electron/electron/issues/47834 ; `hide()` clearing protection:
  https://github.com/electron/electron/issues/45844
- [Unverified] No public verification method for this was found.
- Repository: `docs/execution-plan.md` (N4, Phase 2), ADR-0002, ADR-0003, ADR-0008, ADR-0021,
  ADR-0062, ADR-0066, `apps/desktop/e2e/overlay-acceptance/`,
  `apps/desktop/docs/overlay-acceptance-checklist.md`,
  `apps/documentation/src/content/docs/desktop/flow/live-session.mdx` ("The microphone and
  display menus").
