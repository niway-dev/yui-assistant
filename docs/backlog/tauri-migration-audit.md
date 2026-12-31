# Tauri migration audit — brief

**Status:** open, not started (brief written 2026-09-26). This is the question list an audit must
answer before any Electron → Tauri decision. It is **not** a request to migrate, and nothing below
has been answered yet.

Related: ADR-0003 (overlay stack and Electron pin), ADR-0011 (macOS system audio under screen
recording), and the hub page
[desktop/electron-vs-tauri.md](https://github.com/csdev19/general-knowledge/blob/main/desktop/electron-vs-tauri.md).

# Goal

We are evaluating whether Invisible Assistant could eventually migrate from Electron to Tauri 2 + React + Rust.

This is NOT a request to migrate the application.

We need to understand:

1. whether the critical screen-capture protection behavior can be reproduced;
2. what Electron-specific dependencies actually exist;
3. how much code can be reused;
4. what performance benefits we might realistically gain;
5. what would make a future migration worthwhile.

Base every answer on the actual codebase. Reference exact files/modules/functions where possible.

---

# 1. Screen capture protection — highest priority

Find every place where the application configures or relies on screen capture protection.

Answer:

- Where is `setContentProtection(true)` called?
- Which windows receive it?
- At what point in their lifecycle is it applied?
- Is it applied before or after the window becomes visible?
- Is it ever disabled/re-enabled?
- Are windows recreated during a session?
- Could a recreated window temporarily exist without protection?
- Are there secondary windows that do not have protection enabled?

Show the exact call chain.

---

# 2. What makes the app "invisible" today?

Determine whether screen-share invisibility comes ONLY from:

```ts
setContentProtection(true);
```

or whether other behavior contributes.

Inspect things such as:

- window type
- transparency
- vibrancy
- `alwaysOnTop`
- `visibleOnAllWorkspaces`
- Mission Control behavior
- app Dock visibility
- window level
- focusability
- click-through behavior
- window ownership
- renderer flags
- native Electron behavior
- any platform-specific workaround

Separate:

```text
visual stealth
screen capture exclusion
focus behavior
app-switcher visibility
```

These are different concerns.

---

# 3. Capture test history

Search the repo, issues, docs, ADRs and tests for any evidence of real-world testing against:

- macOS screenshots
- Teams screen sharing
- Zoom
- Google Meet
- QuickTime screen recording
- OBS
- Discord
- Loom

For each existing test, report:

```text
macOS version
Electron version
capture application
capture application version if known
full-screen/window/application sharing mode
result
```

Do not infer missing results.

---

# 4. Screenshot behavior

Determine what happens when:

```text
Cmd + Shift + 3
Cmd + Shift + 4
Cmd + Shift + 5
```

are used while the Invisible Assistant overlay is visible.

Is this behavior actually tested?

If not, explicitly say so.

Also determine whether the app itself uses:

- `desktopCapturer`
- `capturePage`
- ScreenCaptureKit
- CoreGraphics capture
- any screenshot library

and why.

---

# 5. Current window architecture

Document all BrowserWindows.

For each window report:

```text
purpose
creation file
visible/hidden lifecycle
alwaysOnTop
focusable
skip taskbar / Dock behavior
visibleOnAllWorkspaces
fullscreen behavior
contentProtection
transparent/vibrancy settings
ignoreMouseEvents
```

We need to understand which Tauri window primitives would need equivalents.

---

# 6. Electron APIs migration inventory

Search the entire application for Electron APIs.

Group them into:

```text
easy Tauri replacement
requires Rust implementation
requires platform-specific implementation
unknown / risky
```

Pay particular attention to:

- BrowserWindow
- app
- Tray
- globalShortcut
- desktopCapturer
- systemPreferences
- safeStorage
- clipboard
- screen
- powerMonitor
- powerSaveBlocker
- nativeTheme
- shell
- session
- Notification
- ipcMain/ipcRenderer
- preload/contextBridge

Give counts and important call sites.

---

# 7. Renderer portability

Inspect the React renderer.

Identify dependencies on:

```text
Chromium-specific CSS
Electron preload APIs
Node globals
Electron APIs
BrowserWindow behavior
Chromium media behavior
Chromium-specific Web APIs
```

Estimate:

```text
reusable unchanged
small adaptation
substantial rewrite
```

for the renderer.

Pay special attention to:

- glass/vibrancy UI
- transparency
- animations
- audio capture
- AudioWorklet
- fonts
- keyboard handling

WKWebView compatibility matters.

---

# 8. IPC migration

Map the existing:

```text
renderer
↕
preload
↕
Electron main
```

IPC surface.

Report:

- number of exposed APIs;
- number of IPC handlers;
- number of broadcast events;
- largest/most complex payloads;
- any streaming behavior;
- any high-frequency IPC.

Then map each category to a potential Tauri model:

```text
invoke
event
channel
Rust-owned state
sidecar IPC
```

---

# 9. Sidecars

Audit:

- Parakeet/sherpa
- Whisper
- llama.cpp

For each:

```text
spawn logic
lifecycle
health checks
restart behavior
ports
protocol
shutdown
orphan cleanup
bundling
per-platform binary handling
```

Determine how much could be reused conceptually with Tauri's sidecar system.

---

# 10. Performance

Re-run or validate the existing measurements.

Measure:

```text
cold startup
warm startup
idle RAM
idle CPU
hidden overlay RAM
hidden overlay CPU
active overlay RAM
active overlay CPU
STT model RAM
STT decode latency
```

Break RAM/CPU down by process where possible:

```text
Electron browser/main
renderer
GPU
utility processes
Parakeet
llama
Whisper
```

The existing idle CPU problem is especially important.

Find what is responsible for the idle CPU usage.

---

# 11. CPU idle investigation

The previous audit measured unexpectedly high CPU while idle.

Identify whether it comes from:

- React renders
- CSS animations
- timers
- VAD
- AudioWorklet
- microphone capture
- renderer repaint
- transparent/vibrant window rendering
- IPC polling
- model processes
- GPU process
- Electron itself

We need evidence before attributing this to Electron.

---

# 12. Native integrations

Identify every place where Invisible Assistant currently struggles because Electron lacks a suitable API.

Specifically investigate:

```text
global key down/up
push-to-talk
Accessibility
active application
active text field
text injection
non-activating panels
microphone capture
sleep/wake
```

Determine whether moving these responsibilities into Rust in a Tauri application would remove existing workarounds.

---

# 13. Security comparison

Document the current Electron security model:

- `contextIsolation`
- `sandbox`
- Node integration
- CSP
- preload exposure
- IPC validation
- navigation restrictions
- shell/process execution
- local HTTP/WS servers

Identify what would map naturally to Tauri:

```text
Capabilities
Permissions
Scopes
Rust commands
sidecar permissions
```

Do not assume Tauri is automatically safer; compare the actual attack surfaces.

---

# 14. Test architecture

Document the current test stack.

Especially:

- unit tests
- integration tests
- Electron harness
- Playwright
- end-to-end tests
- screenshot tests
- platform tests

Identify which tests could remain unchanged and which depend specifically on Electron.

Estimate the cost of recreating the important E2E coverage with Tauri.

---

# 15. Build and release

Document current:

```text
electron-builder
code signing
notarization
DMG
Windows installer
auto update
release workflow
CI matrix
```

Then identify what would need to change under Tauri.

Pay particular attention to bundling:

```text
Parakeet
Whisper
llama
models
native binaries
```

---

# 16. Migration boundary

Evaluate whether migration could happen incrementally.

Potential architecture:

```text
Phase 1
Existing React UI

Phase 2
Tauri shell + minimal Rust backend

Phase 3
Parakeet/Whisper/Llama as Tauri sidecars

Phase 4
native functionality moved to Rust

Phase 5
remove Electron
```

Determine whether this is realistic given the current repository.

If not, explain why.

---

# 17. Tauri proof-of-concept

Define the smallest possible Tauri spike that reproduces the critical overlay.

It should include ONLY:

```text
React overlay
transparent/glass window
always on top
visible on all macOS Spaces
fullscreen visibility
content protection
hidden from Dock/app switcher if possible
click-through
focus behavior
one global shortcut
```

No AI.

No transcription.

No meetings logic.

Estimate which existing React code could be copied into this spike.

---

# 18. Mandatory capture matrix

For both the existing Electron implementation and the Tauri spike, design a reproducible manual test matrix covering:

```text
macOS built-in screenshot
macOS screen recording
Teams full-screen share
Teams window share
Zoom full-screen share
Zoom window share
Google Meet entire-screen share
Google Meet window share
QuickTime recording
OBS Display Capture
OBS Window Capture
```

Record:

```text
OS version
capture app/version
capture method
Electron/Tauri version
visible / invisible / black / partial
```

This matrix should be considered a blocker for any migration decision.

---

# 19. Migration cost

Estimate migration by subsystem rather than giving one large number.

Classify:

```text
React UI
window management
IPC
STT
AI providers
model lifecycle
settings
storage
security
permissions
tests
packaging
CI
```

For each give:

```text
reuse
adapt
rewrite
```

and explain why.

---

# 20. Final output

After the audit, provide:

## Reasons to remain on Electron

Concrete reasons derived from this codebase.

## Reasons to migrate to Tauri

Concrete reasons derived from this codebase.

## Critical blockers

Especially around content protection and screen sharing.

## Cheap improvements without migration

Things we should fix in Electron regardless.

## Tauri spike

Exact scope needed to validate the hypothesis.

## Migration triggers

Define measurable conditions that would justify migration, such as:

```text
idle RAM
idle CPU
startup latency
native integration complexity
maintenance burden
content-protection parity
```

Do not recommend migration simply because Tauri is newer or Rust is attractive.

The goal is to determine whether Tauri makes Invisible Assistant materially better while preserving the application's most important overlay behavior.
