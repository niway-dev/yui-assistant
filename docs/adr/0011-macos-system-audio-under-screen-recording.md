# ADR 0011 — macOS system audio stays under the Screen Recording permission (CoreAudio Tap opted out)

- **Status:** accepted
- **Date:** 2026-09-04
- **Applies to:** `apps/desktop`'s system/call-audio capture on macOS (Phase 4 subsystem)
- **Supersedes:** the Phase 4 assumption, recorded in [`docs/progress.md`](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-4--permissions-capture-and-honest-status), that the CoreAudio Tap
  path "piggybacks on" the Screen Recording permission.

## Context

Electron `44.1.1` (Chromium 152) captures macOS system audio through the legacy
`getUserMedia({ audio: { mandatory: { chromeMediaSource: "desktop" } }, video: { … } })` form.
Since Electron `v39.0.0-beta.4` the loopback backend behind that form is, by default, Apple's
**CoreAudio Tap** API (Chromium feature `MacCatapLoopbackAudioForScreenShare`); Electron's own
pinned docs (`docs/api/desktop-capturer.md` at `v44.1.1`) document a switch to keep the older
**"Screen & System Audio Recording"** (ScreenCaptureKit) path instead.

The two backends are gated by **different macOS TCC permissions**:

| Backend                        | TCC permission                                                              | Electron 44.1.1 can check it?                                               | Can request it?                                                                                                                 |
| ------------------------------ | --------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| ScreenCaptureKit audio (older) | Screen Recording (`kTCCServiceScreenCapture`)                               | yes — `getMediaAccessStatus("screen")`                                      | nudge via `desktopCapturer`                                                                                                     |
| CoreAudio Tap (default)        | System Audio Recording (`kTCCServiceAudioCapture`) — a **third** permission | **no** — `getMediaAccessStatus` accepts only `microphone`/`camera`/`screen` | **no** API; only a real capture attempt prompts, and only if the _responsible process_ carries `NSAudioCaptureUsageDescription` |

This product's whole permission model — onboarding, the Settings status card, the capture meter —
is built on two checkable kinds (`microphone`, `screen`), and the UI copy already promises that
"system/call audio piggybacks on [Screen Recording]". Under the CoreAudio Tap default that promise
was false: both checkable permissions read `granted` while the actual capture failed with
`NotAllowedError: Permission denied by system`, and nothing in the app could have known in
advance.

It is worse in development. When Electron is launched from a terminal or IDE (`bun run dev`),
macOS attributes TCC requests to that **parent program**, not to Electron — Electron's docs say
so explicitly ("that parent program must contain the Info.plist key"), and `launchctl`/process
ancestry on this machine confirms the responsible process is the terminal (`cmux.app`). The
terminal has Screen Recording and Microphone granted (which is why those two read `granted` and
why screenshots work) but carries no `NSAudioCaptureUsageDescription`, so the CoreAudio Tap
request is refused silently, with no prompt the developer could ever accept.

Evidence ([`docs/progress.md`](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#addendum-permissions-audit-2026-09-04--the-third-macos-permission-dev-mode-tcc-attribution-and-what-changed), Phase 4 addendum of 2026-09-04): a separate-process probe with the
app's exact constraints, same identity, same grants — CoreAudio Tap default → `NotAllowedError:
Permission denied by system`; with `MacCatapLoopbackAudioForScreenShare` disabled → a live
`System Audio` loopback track, RMS up to `0.20` while speech was playing (`0` in silence).

## Decision

**Disable `MacCatapLoopbackAudioForScreenShare` on macOS**, before `app` is ready
(`src/main/index.ts`, via the pure `resolveDisabledChromiumFeatures`/`mergeDisableFeaturesSwitch`
in `src/main/capture/system-audio-strategy.ts`), so system audio is captured through
ScreenCaptureKit and gated by the **Screen Recording permission this app already checks,
requests and displays**. "System audio piggybacks on Screen Recording" becomes true by
construction — in `bun run dev` (the terminal's grant) and in the packaged app (its own grant)
alike — and there are exactly **two** permissions to model, both detected by the same
`permissions:check` call everywhere.

Two honesty rules accompany it, independent of backend:

1. **The attempt is the truth.** A `NotAllowedError` from a real acquisition marks that channel
   `denied` in the meter, whatever the pre-check said (`use-capture.ts`); the next Start re-tests
   rather than remembering.
2. **Never "running" with nothing captured.** If every wanted channel fails, the panel returns to
   Start (the retry) instead of showing Stop.

`NSAudioCaptureUsageDescription` stays in `electron-builder.yml`: harmless, and required the day
the CoreAudio Tap path is re-enabled.

## Alternatives rejected

- **Keep CoreAudio Tap and model a third permission kind.** Electron 44.1.1 exposes no way to
  check or request it; the only "check" is a real capture attempt, which cannot even prompt in
  dev-from-a-terminal. The Settings card would have to say "unknown until you try", and dev
  capture of system audio would stay impossible on this machine. Rejected as strictly less honest
  and less testable than a backend the existing two-permission model already covers.
- **Try CoreAudio Tap first, fall back to ScreenCaptureKit.** The backend is a process-wide
  Chromium feature fixed at startup; a runtime fallback would need a persisted flag and a relaunch.
  Not worth it when the fallback alone meets every product need.
- **Patch the dev terminal / launch dev builds as an app bundle.** Fixes one developer's machine,
  not the product; the packaged app would still hit the un-checkable third permission.

## Consequences

- `apps/desktop/e2e/capture.spec.ts` (`bun run test:e2e:capture`) drives the built app for real —
  Start capture, both meters `active`, no error — and self-skips where Screen Recording or
  Microphone is not granted to the responsible process (CI runners). It is the regression check
  for this decision on every Electron bump (ADR-0003 already requires re-running acceptance
  suites on a bump).
- Process-level audio exclusion (something CoreAudio Tap can do per process) is not available on
  this path. No product requirement needs it today.

## Non-goals

- Changing the Windows (`display-media-loopback`) or Linux (`unavailable`) strategies.
- Adding a camera or any third permission kind.

## See also

- The reusable, product-agnostic version of this knowledge — the TCC model, the backend
  decision rule, dev-mode attribution, and the probe/E2E method — lives in the hub:
  `general-knowledge/desktop/permissions-and-onboarding.md`. This ADR records only this
  product's application of it.

## What would reopen this

- An Electron/Chromium bump removing `MacCatapLoopbackAudioForScreenShare` or the ScreenCaptureKit
  audio path — `test:e2e:capture` is expected to catch it.
- Electron gaining a real check/request API for the System Audio Recording permission.
- A product need for per-process audio exclusion.
