# Overlay acceptance checklist (manual)

Required by `docs/execution-plan.md` Phase 2 regardless of how much of the
automated suite (`bun run test:e2e:overlay`,
`e2e/overlay-acceptance/overlay-acceptance.spec.ts`) passes in a given
environment: `09-reimplementation-reference.md` §1 states plainly that its
four-step platform boundary test is "not unit-testable" and belongs in "the
Playwright `e2e/` suite plus a documented manual checklist per OS, run before
every release." This is that checklist.

**Run this from your own logged-in, interactive session** — double-click the
built app or run these commands from a Terminal window you are directly
using, not through a remote/automated/CI shell. See "Why a manual checklist
is required, not optional" below for why that distinction matters here.

## Before you start

1. Build the app: `cd apps/desktop && bun run build`.
2. Confirm macOS Screen Recording permission is granted to your terminal /
   the Electron binary you'll run: **System Settings → Privacy & Security →
   Screen Recording**. If it's not listed or is off, add/enable it, then
   **fully quit and reopen your terminal app** (macOS caches the grant per
   launched process).
3. Have a way to take a real screenshot of your own screen ready
   (Cmd+Shift+4, or `screencapture` in a **second**, separate terminal — the
   point is a capture from outside the app under test).

## Windows / Linux

This checklist's "Steps" section below is OS-agnostic in structure, but the
actual verification **has not been run on Windows or Linux** — this
repository is built from a macOS-only development environment (see
the [environment-constraint note](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#environment-constraint-recorded-once-applies-to-every-phase-from-here), recorded since Phase 0).
Do not treat a green macOS run as evidence for other platforms.
`platform-overlay-actions.ts`'s Windows/Linux call lists are unit-tested for
correctness of _which Electron calls get made_, which is different from
confirming the OS actually excludes the window from capture — that requires
this checklist run for real on that hardware before release.

## Steps

### 1. Overlay visible over a full-screen app

1. Run the app: `cd apps/desktop && bun run start` (or launch the packaged
   build).
2. Open any other app and put it into full-screen (native macOS full-screen
   — the green button, or any app's own full-screen mode). A blank TextEdit
   document, a browser, anything works — this does not need to be a real
   meeting app.
3. Confirm the overlay window is still visible, drawn above the full-screen
   app.

**Pass:** the overlay is visible above the full-screen app. **Fail:** the
overlay disappears, is drawn behind the full-screen app, or the full-screen
app's Space transition hides it.

### 2. Entire-display capture excludes the overlay

1. With the overlay running and showing something recognisable (its own UI
   is enough — no special marker mode needed for a human check), take a real
   screenshot of the whole display: Cmd+Shift+3 (full screen) or
   Cmd+Shift+4 then Space (window picker) aimed at the overlay itself.
2. Open the resulting screenshot file.

**Pass:** the overlay is not present anywhere in the screenshot — the area it
occupies on screen shows whatever is behind it instead. **Fail:** the
overlay (or any part of it) appears in the screenshot.

Optional, stronger check: start a real screen share in Zoom/Meet/Teams/
QuickTime screen recording and confirm the overlay never appears to the other
party / in the recording.

### 3. The negative case (control build)

1. Quit the app.
2. Re-launch it with content protection explicitly disabled:
   `OVERLAY_DISABLE_CONTENT_PROTECTION=1 bun run start` (from
   `apps/desktop`). This only has any effect in an unpacked/dev run — see
   `src/main/overlay/content-protection-gate.ts`; a real packaged build
   ignores this variable entirely, which is itself worth spot-checking once
   per release (launch a signed build with the variable set in your shell
   and confirm the overlay is still excluded from a screenshot).
3. Repeat step 2 above (take a real screenshot / screen share of the whole
   display).

**Pass:** the overlay **does** appear in the screenshot this time — proving
the capture path itself is real, not merely failing to see the window for an
unrelated reason (a wrong display, a minimised window, etc.). **Fail:** the
overlay is still absent — this means step 2's "pass" was **not** trustworthy
evidence of real content protection; do not accept step 2 as verified until
this step distinguishes the two.

### 4. Hide, restore, and screenshot don't steal focus

1. Focus a different app (e.g. click into a text editor and start typing a
   sentence, cursor blinking, ready to receive keystrokes).
2. Trigger the overlay's hide (once Phase 3 ships a shortcut for this, use
   it; until then, this can be exercised via `bun run test:e2e:overlay`'s
   `step 4a` test, which calls the exact same `hide()`/`showInactive()` code
   path programmatically).
3. Confirm the other app is still the one receiving your keystrokes — type
   another character and confirm it lands in that app's text field, not
   nowhere / not in the overlay.
4. Restore the overlay the same way. Repeat the keystroke check.
5. Take a screenshot (step 2's capture) while the other app is focused;
   confirm the focused app/cursor is unaffected afterwards.

**Pass:** the other app never loses focus/keyboard input at any point.
**Fail:** focus moves to the overlay (or anywhere else) at any point.

## What the automated suite already covers, and what it can't

`bun run test:e2e:overlay` automates as much of the above as the running
environment allows, and — critically — **checks whether it can trust its own
results before asserting anything**, via two preflight checks in its
`beforeAll` (see `e2e/overlay-acceptance/helpers.ts`):

- **Screen Recording permission** — `checkScreenRecordingPermission()`.
  Without this, steps 2/3 cannot run a real capture at all.
- **Capture pipeline sanity** — `checkCapturePipelineSanity()`. Launches a
  completely ordinary, content-protection-free window and confirms it _is_
  found in a real capture, before trusting that an _absent_ marker in the
  protected case means anything. Some automated/headless execution contexts
  can create and paint Electron windows that are never actually composited
  onto the real, physically-captured display at all — in which case a
  protected window's marker being "absent" from a capture is meaningless
  (it would be equally absent whether protected or not), and this check
  catches that before the suite would otherwise report a false pass.
- **Window activation availability** — `checkWindowActivationAvailable()`.
  Some of the same execution contexts also cannot grant a spawned window
  real OS focus at all (`isFocused()` reads `false` for every window,
  always) — in which case a "focus was preserved" assertion would pass for
  the wrong reason (nothing ever had focus to lose), not because the app's
  `hide()`/`showInactive()` behaviour is actually correct.

**Why a manual checklist is required, not optional:** this repository's own
first real run of this suite (recorded in the [archived Phase 2 entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-2--protected-overlay--highest-risk))
hit exactly the second and third conditions above — inside the automated
agent environment that built this phase, Electron windows render correctly
via CDP (Playwright's own screenshot of the window's content) but never reach
the real, physically-captured display, and no spawned window can obtain real
OS focus. Both preflight checks correctly detected this and the suite
skipped the steps that depend on them (steps 1b, 2, 3, 4b) rather than
reporting a false pass. **This means the core capture-exclusion claim (N4)
has not yet been demonstrated by an automated run in this repository — a
human must run this checklist (or `bun run test:e2e:overlay` from their own
interactive session, where the preflight checks are expected to pass) before
this exit criterion can be considered met.**
