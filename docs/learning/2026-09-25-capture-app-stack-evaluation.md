# Capture app stack evaluation: what Invisible Assistant can and cannot give it

**Date:** 2026-09-25, updated 2026-09-29 · **Status:** evaluation, **no decision
taken**. There is no ADR yet. Write one when the stack is chosen. ·
**Evidence:** `2026-09-25-desktop-resource-and-latency-measurements.md`

## One-minute summary

A new macOS-first voice capture / personal memory app is being considered. It
would:

- run in the background and start recording from a global hotkey;
- transcribe locally with Parakeet;
- keep both the raw and an AI-refined transcript;
- write Markdown into an Obsidian vault that Google Drive syncs;
- optionally dictate into the focused app.

The question is which stack to use (Electron, Swift, Tauri, or a hybrid) and
how much of this repository it can reuse.

- **What is portable is already portable.** Parakeet runs as a separate
  executable behind its own websocket protocol. `packages/overlay-core` has no
  Electron import, and `no-electron-dependency.test.ts` enforces that. The AI
  providers speak HTTP.
- **The two features that define the new product are the two Electron cannot
  do.**
  - Push-to-talk: `globalShortcut` reports no key release and no
    modifier-only combination.
  - Typing into another app: there is no text-injection or Accessibility API.

  Neither exists in this repository today. Both need native code under any
  stack. Neither alone justifies a migration: a small native helper covers
  both.

- **This app's idle cost is a problem whatever the stack.** It uses about
  300 MB and **11–32 % CPU with nothing running**. The CPU cause is not
  identified.
- **Recommended direction, not decided:**
  - a separate app in this monorepo;
  - an Electron host for the UI and the TypeScript core;
  - a small Swift helper for hotkeys, text injection, the focused app and
    (possibly) audio;
  - Parakeet as a sidecar;
  - the vault format as the contract between the apps.

### What changed on `main` after the evaluation

The evaluation read `main` at `fea81fe`. Since then:

- **Parakeet v3 replaced v2** (ADR-0022). It covers 25 languages, so the
  earlier "English only" objection is gone. Spanish was measured in
  `2026-09-26-parakeet-v3-vs-whisper.md`.
- **Whisper was removed** (ADR-0025). There is one engine now, and
  `TranscriptionService` no longer chooses between two.
- **Parakeet's per-token confidence gates speech** (ADR-0023). Before, it was
  parsed and dropped.
- **Engines will ship inside the signed app** (ADR-0024). That ADR is
  accepted but **not implemented**. Until it is, runtimes are still installed
  by script into `userData`.

The resource measurements were taken on **v2**. v3 has the same architecture
and size class, but its numbers were not re-measured in this app.

### Open questions

- What burns CPU at idle? Every stack option should be judged after it is
  fixed, not before.
- Does macOS attribute Accessibility and Input Monitoring to the app when a
  helper binary inside an Electron bundle asks for them? The hybrid depends
  on it.
- Should Parakeet stay loaded (+0.5–0.85 GB) or load on each hotkey
  (+0.7–1.2 s)? Or unload after an idle timeout?

### Out of scope

The new product's own design (note schema, routing rules, prompts), and any
change to Invisible Assistant itself.

## 1. The current architecture, as it bears on capture

| Concern                    | Where it lives                                                                                                                                                                       | Coupled to Electron?               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------- |
| Mic capture                | Renderer: `features/capture/mic-capture.ts` (`getUserMedia({ audio: true })`) → `AudioContext` at 16 kHz → the `pcm-tap` worklet → 20 ms frames → RMS VAD from `overlay-core/vad.ts` | Yes: needs a live renderer         |
| Segments to STT            | IPC `transcription.submitSegment` → main → `encodeWav16` → engine port                                                                                                               | IPC only                           |
| STT engine                 | Child process `sherpa-onnx-offline-websocket-server`, one websocket per segment (`sherpa-process.ts`, `sherpa-transcription.ts`)                                                     | **No**                             |
| Reasoning                  | `ProviderPort` (`overlay-core/provider-port.ts`), with Gemini and `llama-server` adapters                                                                                            | No (credentials use `safeStorage`) |
| Files                      | `overlay-core`: `atomic-file.ts` (write-then-rename + SHA-256 revision), `frontmatter.ts`, `event-log.ts`, `transcript-md.ts`, `session-store.ts`                                    | No                                 |
| Windows                    | Three `BrowserWindow`s (base, widget, panel), each with its own renderer                                                                                                             | Yes                                |
| Hotkeys, tray, permissions | `globalShortcut`, `Tray`, `systemPreferences`                                                                                                                                        | Yes                                |

Capture lives in a renderer. That means recording survives a hidden window,
but not a renderer that is destroyed or crashes. For a resident capture
service, this is the main structural limit.

## 2. Parakeet: already host-independent

- **It is a separate executable with its own protocol.** Messages are a 4-byte
  LE sample rate, a 4-byte LE byte length, then float32 samples in frames of at
  most 10 KiB. The reply is one JSON message per utterance.
- **Any host can reuse it without touching inference.** It can spawn the same
  binary, or load sherpa-onnx in-process through its C or Swift API or a Rust
  crate.
- **The only Electron-specific fact** is why it is a child process at all: the
  `sherpa-onnx-node` N-API addon throws "External buffers are not allowed"
  inside Electron.
- **Proposed seam for a shared `stt` package.** It builds on the existing
  `TranscriptionPort`:

```ts
export interface PcmAudio {
  sampleRate: 16_000;
  samples: Float32Array;
} // no WAV round-trip

export interface Transcript {
  text: string;
  segments: { startMs: number; endMs: number; text: string; meanTokenLogProb?: number }[];
  language?: string;
  engine: { id: string; model: string; runtimeVersion: string };
  decodeMs: number;
}

export interface SttEngine {
  readonly capabilities: {
    languages: readonly string[];
    tokenConfidence: boolean;
    streaming: false;
  };
  transcribe(audio: PcmAudio, signal?: AbortSignal): Promise<Transcript>;
}

/** Process lifecycle — the only host-specific part. */
export interface SttRuntime {
  ensureStarted(): Promise<SttEngine>;
  release(opts?: { idleAfterMs?: number }): void;
  readonly state: "stopped" | "starting" | "ready" | "failed";
}
```

`start()` and `stop()` belong to capture, not to STT. The real platform
boundary is the websocket protocol, not this TypeScript interface.

## 3. Electron limitations that actually affect this product

| Limitation (evidence)                                                         | Class                                                              |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| The sherpa addon cannot load, so the engine runs as a subprocess              | Workaround exists (implemented, and it isolates the engine better) |
| Capture is bound to a renderer's lifecycle (`use-session-capture.ts`)         | Meaningful limitation for a resident service                       |
| `getUserMedia({ audio: true })` turns on AEC, noise suppression and AGC       | Minor: a constraint change                                         |
| `globalShortcut` gives no key-up and no modifier-only combination             | Meaningful: needs a helper, not a migration                        |
| No text-injection or Accessibility API                                        | Meaningful: needs a helper                                         |
| Clicking the overlay activates the app and steals focus from the target field | Workaround exists (a non-activating panel)                         |
| About 300 MB idle across three renderers                                      | Meaningful: partly inherent, partly design                         |
| 11–32 % idle CPU                                                              | Probably our defect. Not evidence against Electron until diagnosed |

None of these, by itself, is a reason to migrate.

## 4. What native code would buy

| Current gap                            | Native API                                                                                  | Solvable by a helper?                                                 |
| -------------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Push-to-talk                           | `CGEventTap` or a global `NSEvent` monitor                                                  | Yes                                                                   |
| Dictation into the focused app         | Save the pasteboard → set text → `CGEvent` Cmd+V → restore; `AXUIElement` to find the field | Yes                                                                   |
| Identify the frontmost app and field   | `NSWorkspace.frontmostApplication`, AX                                                      | Yes                                                                   |
| Capture without a renderer             | An `AVAudioEngine` input tap, with PCM sent over a socket                                   | Yes                                                                   |
| An overlay that never takes focus      | `NSPanel` with `.nonactivatingPanel`                                                        | Yes (a small SwiftUI HUD)                                             |
| Idle memory                            | A SwiftUI menu-bar app                                                                      | Partly: keep the helper resident and launch the Electron UI on demand |
| Parakeet on the ANE instead of the CPU | CoreML                                                                                      | No. Not measured either                                               |

## 5. Options

|             | A: a mode inside this app                                           | B: a separate app sharing packages   | C: a separate app with its own stack      |
| ----------- | ------------------------------------------------------------------- | ------------------------------------ | ----------------------------------------- |
| Reuse       | Maximal, immediate                                                  | High, through extracted packages     | Low: contracts, models and knowledge only |
| Permissions | Adds Accessibility to an app that already asks for Screen Recording | Each app asks only for what it needs | Same as B                                 |
| Identity    | Mixes "protected meeting overlay" with "dictation"                  | Clear                                | Clear                                     |
| Resources   | This app becomes resident, with Parakeet loaded                     | Chromium twice when both apps run    | Minimal                                   |
| Release     | Coupled to this app                                                 | Same pipeline, separate cadence      | A new pipeline                            |

The three architectures, by priority:

- **Ship fast:** A.
- **Best macOS experience:** a pure Swift / SwiftUI app with Parakeet
  in-process.
- **Long term:** B plus the Swift helper. Supporting Windows later means
  rewriting only the helper.

Decision matrix (Excellent / Good / Acceptable / Poor):

| Criterion             | Electron                             | Swift               | Tauri      |
| --------------------- | ------------------------------------ | ------------------- | ---------- |
| Reuse of current code | Excellent                            | Poor                | Acceptable |
| Parakeet integration  | Good                                 | Excellent           | Good       |
| macOS integration     | Acceptable                           | Excellent           | Acceptable |
| Idle RAM              | Poor                                 | Excellent           | Good       |
| Startup latency       | Good                                 | Excellent           | Good       |
| Recording latency     | Acceptable                           | Good (not measured) | Acceptable |
| UI freedom            | Excellent                            | Good                | Good       |
| Dictation reliability | Poor without a helper, Good with one | Excellent           | Acceptable |
| Development speed     | Excellent                            | Poor                | Acceptable |
| Maintenance           | Acceptable                           | Good                | Acceptable |
| Cross-platform        | Good                                 | Poor                | Good       |
| Packaging complexity  | Acceptable                           | Good                | Acceptable |

Tauri was ruled out on the evidence here. Its costs are close to Swift's: the
main process moves to Rust or a sidecar, and WKWebView differs from Chromium
for the glass UI. It still lacks Swift's macOS ceiling.

## 6. What would change the recommendation

- **Move to full Swift** if any of these happens:
  - the helper grows its own UI and state;
  - after the idle-CPU fix, the host cannot idle near 0 % CPU and
    ~150–200 MB;
  - iOS becomes a priority. Note that iOS cannot dictate into other apps at
    all, because keyboard extensions have no microphone access.
  - CoreML Parakeet in-process measures clearly better.
- **Fall back to option A** if macOS does not attribute Accessibility to a
  helper inside an Electron bundle.

## 7. Suggested first steps

1. Find and fix the idle CPU in this app. The result is useful under any
   option.
2. Run a one- to two-day Swift helper spike: key-down/key-up push-to-talk and
   pasteboard + `CGEvent` injection into Notes, Slack, VS Code, Chrome and
   Obsidian, from a helper launched by an Electron app.
3. Only then extract shared packages (`audio-core`, `stt`, `ai`, `vault`).
   Each one needs an ADR, per `CLAUDE.md`.
