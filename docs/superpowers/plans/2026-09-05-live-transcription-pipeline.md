# Live Transcription Pipeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Real captured audio (microphone → `ME`, system audio → `THEM`) becomes `speech` events in the live thread through a locally run `whisper-server`, started and stopped by the app, with the same pipeline doubling as the benchmark harness.

**Architecture:** The renderer owns audio: a 16 kHz `AudioContext`, one `AudioWorklet` tap per channel feeding `overlay-core`'s existing VAD; only closed segments cross IPC as 16-bit PCM. The main process owns the engine: a runtime locator (fixed `userData` paths), a `whisper-server` child with `/health` readiness and coordinated shutdown, a product-owned `TranscriptionPort` implemented with direct `fetch`, and an orchestrator with a bounded FIFO queue that validates session identity twice, applies D25/D23 filters, and appends `speech` events through the existing thread broadcast. Ask freezes a capture-clock cutoff, flushes open audio, and waits a bounded time for work through that cutoff.

**Tech Stack:** Electron 44.1.1 (pinned), electron-vite, React 19, TypeScript strict, vitest, Playwright, bun workspaces; `whisper.cpp` `v1.9.2` built from source; `@tanstack/ai@0.53.0` stays in the reasoning path only.

**Spec:** `docs/specs/2026-09-04-live-transcription-pipeline-design.md` (review round 1 applied). Read it first; every task below cites the section it implements. Companion: `docs/adr/0012-local-runtime-binaries.md` (must be **accepted** before Task 7 onward is merged — the plan can be executed on a branch before that, but not merged).

## Global Constraints

- **Clean room (ADR-0002):** never open, list, grep or search `cheating-daddy-cris/src`, `test/` or `tools/`. Inputs are this spec, this repo, and vendor docs only.
- **Renderer never touches Node:** `contextIsolation: true`, `nodeIntegration: false`; every main↔renderer call goes through `IPC_CHANNELS` + `DesktopApi` in `src/shared/types`, exposed by `src/preload/index.ts`, faked by `src/renderer/src/test/fake-api.ts`.
- **`packages/overlay-core` has no `electron` import and no `process.platform` read** — `no-electron-dependency.test.ts` scans the tree and fails otherwise.
- **`@tanstack/ai` is not used for transcription** (spec §3). Do not add `@tanstack/ai-openai` or any transcription adapter in this plan.
- **`whisper.cpp` tag `v1.9.2`**; always send `language=auto` explicitly; always send 16 kHz mono 16-bit WAV; readiness is `GET /health` (200 ready / 503 loading).
- **Every artifact is English** (code, comments, tests, commits, docs, i18n _keys_; `es.json` values are Spanish product copy).
- **All numbers not in code constants are estimates** until the benchmark (Task 19) measures them; never write a measured claim before then.
- **Test discipline:** vitest for units (`bun run test` inside the package), `bun run verify` at the repo root before every commit claim, Playwright e2e only against the built app (`bun run build` first, in `apps/desktop`).
- **Commits** on a feature branch created via `superpowers:using-git-worktrees`; never on `main`. Commit messages end with `Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>`.
- **Paths in this plan are repo-relative.** `overlay-core` = `packages/overlay-core`; `desktop` = `apps/desktop`.

---

## File structure (locked decisions)

| Area             | File                                                                                                     | Responsibility                                                         |
| ---------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| overlay-core     | `src/audio-math.ts` (modify)                                                                             | `floatTo16BitPcm`, `downmixToMono` — pure sample math                  |
| overlay-core     | `src/wav.ts` (create)                                                                                    | `encodeWav16(pcm16, sampleRate)` — 44-byte header + bytes              |
| overlay-core     | `src/testing/audio-fixtures.ts` (modify)                                                                 | `encodeWav` delegates to `wav.ts` (DRY)                                |
| overlay-core     | `src/session-context.ts` (modify)                                                                        | `SpeechEvent.durationMs?`; ordering comment                            |
| overlay-core     | `src/event-log.ts` (modify)                                                                              | validator accepts `durationMs`                                         |
| overlay-core     | `src/thread-view.ts` (modify)                                                                            | `endedAt = t + durationMs`                                             |
| overlay-core     | `src/digest.ts` (modify)                                                                                 | sort by `t` in `buildDigestTranscript`                                 |
| overlay-core     | `src/vad.ts` (modify)                                                                                    | `vadFlush`, `VadChannel.flush`, `"flush"` end reason, `lastFrameIndex` |
| overlay-core     | `src/transcription-port.ts` (create)                                                                     | product-owned port types                                               |
| overlay-core     | `src/speech-from-transcription.ts` (create)                                                              | filters + echo + speaker + timing → `SpeechEvent \| null`              |
| overlay-core     | `src/wer.ts` (create)                                                                                    | word error rate for the benchmark                                      |
| desktop shared   | `src/shared/types/transcription.ts` (create), `ipc.ts`, `electron-api.ts`, `index.ts`, `ask.ts` (modify) | contracts                                                              |
| desktop preload  | `src/preload/index.ts` (modify)                                                                          | `window.api.transcription`, `ask.resolvePending`                       |
| desktop main     | `src/main/transcription/runtime-locator.ts` (create)                                                     | fixed-path resolution (Plan 2 seam)                                    |
| desktop main     | `src/main/transcription/whisper-process.ts` (create)                                                     | spawn, `/health`, stop, record file, orphan cleanup                    |
| desktop main     | `src/main/transcription/whisper-server-transcription.ts` (create)                                        | `TranscriptionPort` over `fetch`                                       |
| desktop main     | `src/main/transcription/transcription-service.ts` (create)                                               | validation, queue, settle barrier, events                              |
| desktop main     | `src/main/transcription/replay-fixtures.ts` (create)                                                     | env-gated WAV fixtures for e2e/replay                                  |
| desktop main     | `src/main/ipc/transcription.ipc.ts` (create)                                                             | IPC surface                                                            |
| desktop main     | `src/main/ipc/thread.ipc.ts` (modify)                                                                    | `appendAndBroadcast`                                                   |
| desktop main     | `src/main/ipc/session.ipc.ts` (modify)                                                                   | `onStarted`/`onClosing` hooks                                          |
| desktop main     | `src/main/ai/ask-session.ts`, `src/main/ipc/ask.ipc.ts` (modify)                                         | cutoff, settle wait, context-incomplete, resolve                       |
| desktop main     | `src/main/index.ts` (modify)                                                                             | single-instance lock, wiring, coordinated quit                         |
| desktop renderer | `src/renderer/src/features/capture/pcm-tap.worklet.ts` (create)                                          | 320-sample mono frames                                                 |
| desktop renderer | `src/renderer/src/features/capture/capture-engine.ts` (create)                                           | module singleton: streams, VAD, submit, flush, cutoff                  |
| desktop renderer | `src/renderer/src/features/capture/use-capture.ts` (rewrite)                                             | `useSyncExternalStore` binding, same return shape                      |
| desktop renderer | `src/renderer/src/features/capture/capture-panel.tsx` (modify)                                           | inert during a session                                                 |
| desktop renderer | `src/renderer/src/features/session/session-controls.tsx` (modify)                                        | Start/Close also start/stop capture                                    |
| desktop renderer | `src/renderer/src/features/transcription/use-transcription-state.ts` (create)                            | engine state hook                                                      |
| desktop renderer | `src/renderer/src/features/thread/live-thread-panel.tsx` (modify)                                        | status line                                                            |
| desktop renderer | `src/renderer/src/features/ask/use-ask.ts`, `ask-panel.tsx` (modify)                                     | cutoff at activation, pending-context choices                          |
| desktop renderer | `src/renderer/src/test/fake-api.ts` (modify)                                                             | fakes for the new namespaces                                           |
| i18n             | `packages/i18n/messages/en.json`, `es.json` (modify)                                                     | new keys                                                               |
| desktop scripts  | `scripts/setup-local-runtimes.sh` (create), `scripts/bench-stt.ts` (create)                              | runtime setup, benchmark                                               |
| desktop e2e      | `e2e/transcription-replay.spec.ts` (create)                                                              | replay-mode end to end                                                 |
| docs             | `docs/progress.md`, `docs/execution-plan.md`, `docs/provenance-ledger.md` (modify)                       | records                                                                |

---

### Task 0: Spike — AudioWorklet + 16 kHz context in the built app (throwaway)

Spec §1 "Background behaviour", §7 "Ask cutoff", delivery step 1. This answers the only untested renderer assumptions. Nothing from this task ships except a findings note.

**Files:**

- Temporarily modify: `apps/desktop/src/renderer/src/features/capture/use-capture.ts`, create `apps/desktop/src/renderer/src/features/capture/pcm-tap.worklet.ts` (the real worklet from Task 13 may be reused verbatim)
- Commit only: `docs/progress.md` (new section "Phase 11 — Plan 1 spike findings")

- [ ] **Step 1: Write the worklet exactly as Task 13 specifies** (copy the code block from Task 13 Step 3 into `pcm-tap.worklet.ts`).

- [ ] **Step 2: Wire a throwaway tap into `use-capture.ts`'s `start()`**

Inside `start()`, after `const context = new AudioContext();`, replace that line and add a tap for each rig:

```ts
const context = new AudioContext({ sampleRate: 16000 });
await context.audioWorklet.addModule(pcmTapWorkletUrl); // import pcmTapWorkletUrl from "./pcm-tap.worklet?worker&url";
// ...after each `buildRig(...)`:
const tap = new AudioWorkletNode(context, "pcm-tap", { numberOfInputs: 1, numberOfOutputs: 0 });
context.createMediaStreamSource(stream).connect(tap);
let frames = 0;
tap.port.onmessage = (event: MessageEvent<Float32Array>) => {
  frames += 1;
  if (frames % 50 === 0) console.log(`[spike] ${label} frames=${frames} len=${event.data.length} rate=${context.sampleRate}`);
};
```

- [ ] **Step 3: Build and run the real app, record what you observe**

Run: `cd apps/desktop && bun run build && ./node_modules/.bin/electron out/main/index.js`
Check in DevTools console (F12): (a) `rate=16000` and `len=320` for MIC; (b) start system audio (play a video) and confirm `len=320` for SYS with a stereo source; (c) minimize the window for 30 s — frames keep counting; (d) switch to the Settings tab — capture stops (this is the known defect Task 14 fixes; record it); (e) no CSP violation in the console.

- [ ] **Step 4: Record findings, revert the throwaway code**

Append to `docs/progress.md` a section `## Phase 11 — Plan 1 spike findings (YYYY-MM-DD)` with the five observations as a bullet list (what was tried, exact console output for a and b, pass/fail for c–e). Then `git checkout -- apps/desktop/src/renderer/src/features/capture/use-capture.ts` and delete the worklet file (Task 13 recreates it).

- [ ] **Step 5: Commit**

```bash
git add docs/progress.md
git commit -m "docs: record Plan 1 spike findings for AudioWorklet and 16 kHz capture

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 1: overlay-core — PCM conversion, downmix, WAV encoder

Spec §1 (VAD → 16-bit PCM), §6 (`encodeWav16`), file table (`wav.ts`).

**Files:**

- Modify: `packages/overlay-core/src/audio-math.ts`
- Create: `packages/overlay-core/src/wav.ts`
- Modify: `packages/overlay-core/src/testing/audio-fixtures.ts` (delegate `encodeWav`)
- Modify: `packages/overlay-core/package.json` (`./wav` export, both `exports` and `publishConfig.exports`), `packages/overlay-core/tsdown.config.ts` (`wav` entry)
- Test: `packages/overlay-core/src/audio-math.test.ts`, `packages/overlay-core/src/wav.test.ts`

**Interfaces:**

- Produces: `floatTo16BitPcm(samples: Float32Array): Uint8Array` (little-endian int16, clamped, rounded), `downmixToMono(channels: readonly Float32Array[]): Float32Array`, `encodeWav16(pcm16: Uint8Array, sampleRate: number): Uint8Array`.

- [ ] **Step 1: Write the failing tests**

`packages/overlay-core/src/audio-math.test.ts` (append to the existing file, keep existing tests):

```ts
import { downmixToMono, floatTo16BitPcm } from "./audio-math";

describe("floatTo16BitPcm", () => {
  it("encodes little-endian int16, rounding and clamping", () => {
    const bytes = floatTo16BitPcm(new Float32Array([0, 1, -1, 0.5, 2, -2]));
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(bytes.byteLength).toBe(12);
    expect(view.getInt16(0, true)).toBe(0);
    expect(view.getInt16(2, true)).toBe(32767);
    expect(view.getInt16(4, true)).toBe(-32767);
    expect(view.getInt16(6, true)).toBe(16384);
    expect(view.getInt16(8, true)).toBe(32767); // clamped
    expect(view.getInt16(10, true)).toBe(-32767); // clamped
  });
});

describe("downmixToMono", () => {
  it("averages channels sample by sample", () => {
    const mono = downmixToMono([new Float32Array([1, 0.5]), new Float32Array([0, 0.5])]);
    expect(Array.from(mono)).toEqual([0.5, 0.5]);
  });
  it("returns the single channel unchanged for mono input", () => {
    const input = new Float32Array([0.1, 0.2]);
    expect(downmixToMono([input])).toBe(input);
  });
  it("returns an empty buffer for no channels", () => {
    expect(downmixToMono([]).length).toBe(0);
  });
});
```

`packages/overlay-core/src/wav.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { floatTo16BitPcm } from "./audio-math";
import { decodeWav } from "./testing";
import { encodeWav16 } from "./wav";

describe("encodeWav16", () => {
  it("writes the canonical 44-byte header for 16 kHz mono 16-bit PCM", () => {
    const pcm16 = floatTo16BitPcm(new Float32Array([0.25, -0.25]));
    const wav = encodeWav16(pcm16, 16000);
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    const ascii = (offset: number, length: number) =>
      Array.from({ length }, (_, i) => String.fromCharCode(view.getUint8(offset + i))).join("");
    expect(wav.byteLength).toBe(44 + 4);
    expect(ascii(0, 4)).toBe("RIFF");
    expect(view.getUint32(4, true)).toBe(36 + 4);
    expect(ascii(8, 4)).toBe("WAVE");
    expect(ascii(12, 4)).toBe("fmt ");
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint32(28, true)).toBe(32000); // byte rate
    expect(view.getUint16(32, true)).toBe(2); // block align
    expect(view.getUint16(34, true)).toBe(16);
    expect(ascii(36, 4)).toBe("data");
    expect(view.getUint32(40, true)).toBe(4);
  });

  it("round-trips through the existing decoder", () => {
    const samples = new Float32Array([0, 0.5, -0.5, 0.999]);
    const decoded = decodeWav(encodeWav16(floatTo16BitPcm(samples), 16000));
    expect(decoded.sampleRate).toBe(16000);
    expect(decoded.samples.length).toBe(4);
    expect(decoded.samples[1]).toBeCloseTo(0.5, 3);
  });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd packages/overlay-core && bun run test -- audio-math wav`
Expected: FAIL — `floatTo16BitPcm`, `downmixToMono`, `encodeWav16` are not exported.

- [ ] **Step 3: Implement**

Append to `packages/overlay-core/src/audio-math.ts`:

```ts
/**
 * Web-Audio float `[-1, 1]` → little-endian signed 16-bit PCM bytes, the
 * sample format whisper-server consumes. Clamped so an out-of-range float
 * never wraps; rounded so a full-scale 1.0 lands on 32767, not 32766.
 */
export function floatTo16BitPcm(samples: Float32Array): Uint8Array {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]!));
    view.setInt16(i * 2, Math.round(clamped * 32767), true);
  }
  return bytes;
}

/**
 * Averages N channels into one. System audio is commonly stereo and the
 * microphone mono; the VAD and Whisper always see one channel (spec §1).
 * A single channel is returned as-is (no copy); no channels yields an
 * empty buffer rather than throwing.
 */
export function downmixToMono(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return channels[0]!;
  const length = channels[0]!.length;
  const mono = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    let sum = 0;
    for (const channel of channels) sum += channel[i] ?? 0;
    mono[i] = sum / channels.length;
  }
  return mono;
}
```

Create `packages/overlay-core/src/wav.ts`:

```ts
/**
 * Minimal RIFF/WAVE container for mono 16-bit PCM — the one shape this
 * product ever hands to a transcription engine (spec §3, §6). Pure: bytes in,
 * bytes out. `testing/audio-fixtures.ts`'s `encodeWav` delegates here so
 * there is exactly one header writer in the package.
 */

const HEADER_BYTES = 44;

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
}

export function encodeWav16(pcm16: Uint8Array, sampleRate: number): Uint8Array {
  if (pcm16.byteLength % 2 !== 0) {
    throw new Error("encodeWav16: pcm16 byte length must be even (16-bit samples)");
  }
  const numChannels = 1;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const out = new Uint8Array(HEADER_BYTES + pcm16.byteLength);
  const view = new DataView(out.buffer);
  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + pcm16.byteLength, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, pcm16.byteLength, true);
  out.set(pcm16, HEADER_BYTES);
  return out;
}
```

In `packages/overlay-core/src/testing/audio-fixtures.ts`, replace the body of `encodeWav` with a delegation (keep `WavAudio`, `decodeWav`, everything else):

```ts
import { floatTo16BitPcm } from "../audio-math";
import { encodeWav16 } from "../wav";

/** Encodes mono 16-bit PCM WAV — delegates to `wav.ts`, the package's single header writer. */
export function encodeWav(audio: WavAudio): Uint8Array {
  return encodeWav16(floatTo16BitPcm(audio.samples), audio.sampleRate);
}
```

Delete the now-unused `writeAsciiString` only if nothing else in the file uses it (`readAsciiString` stays for `decodeWav`).

Add to `packages/overlay-core/package.json` `exports`: `"./wav": "./src/wav.ts"`; to `publishConfig.exports`: `"./wav": "./dist/wav.mjs"`; to `tsdown.config.ts` `entry`: `wav: "src/wav.ts"`.

- [ ] **Step 4: Run the package tests**

Run: `cd packages/overlay-core && bun run test`
Expected: PASS, including the existing `vad.test.ts`/bench fixtures that use `encodeWav`.

- [ ] **Step 5: Commit**

```bash
git add packages/overlay-core
git commit -m "feat(overlay-core): add 16-bit PCM conversion, mono downmix and WAV encoder

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 2: overlay-core — `durationMs` on speech events, `endedAt`, ordering

Spec §6 "Time semantics, decided" items 1–3.

**Files:**

- Modify: `packages/overlay-core/src/session-context.ts:20-31`, `packages/overlay-core/src/event-log.ts:36-41`, `packages/overlay-core/src/thread-view.ts:129-146`, `packages/overlay-core/src/digest.ts` (`buildDigestTranscript`), `apps/desktop/src/main/ai/ask-session.ts` (`buildTranscript`)
- Test: `packages/overlay-core/src/thread-view.test.ts`, `packages/overlay-core/src/event-log.test.ts`, `packages/overlay-core/src/digest.test.ts`, `apps/desktop/src/main/ai/ask-session.test.ts`

**Interfaces:**

- Produces: `SpeechEvent.durationMs?: number` (additive, optional).

- [ ] **Step 1: Write the failing tests**

Append to `packages/overlay-core/src/thread-view.test.ts`:

```ts
describe("speech duration (spec §6)", () => {
  it("two consecutive max-length cuts merge into one turn when durationMs closes the gap", () => {
    const first: SpeechEvent = { t: 0, kind: "speech", speaker: "them", text: "one", durationMs: 12_000 };
    const second: SpeechEvent = { t: 12_000, kind: "speech", speaker: "them", text: "two", durationMs: 3_000 };
    const rows = projectThread([first, second]) as SpeechThreadRow[];
    expect(rows).toHaveLength(1);
    expect(rows[0]!.text).toBe("one two");
    expect(rows[0]!.startedAt).toBe(0);
    expect(rows[0]!.endedAt).toBe(15_000);
  });

  it("without durationMs, endedAt is t and 12 s apart does not merge (backward compatibility)", () => {
    const rows = projectThread([
      { t: 0, kind: "speech", speaker: "them", text: "one" },
      { t: 12_000, kind: "speech", speaker: "them", text: "two" },
    ]);
    expect(rows).toHaveLength(2);
  });
});
```

Append to `packages/overlay-core/src/event-log.test.ts`:

```ts
describe("durationMs validation", () => {
  it("accepts an optional finite durationMs on speech and rejects a non-numeric one", () => {
    expect(isValidSessionEvent({ t: 1, kind: "speech", speaker: "me", text: "hi", durationMs: 250 })).toBe(true);
    expect(isValidSessionEvent({ t: 1, kind: "speech", speaker: "me", text: "hi" })).toBe(true);
    expect(isValidSessionEvent({ t: 1, kind: "speech", speaker: "me", text: "hi", durationMs: "x" })).toBe(false);
  });
});
```

(Import `isValidSessionEvent` from `./event-log` at the top if the file does not already.)

Append to `packages/overlay-core/src/digest.test.ts`:

```ts
describe("buildDigestTranscript ordering (spec §6)", () => {
  it("sorts by t so a late-appended earlier turn reads in spoken order", () => {
    const text = buildDigestTranscript([
      { t: 2_000, kind: "speech", speaker: "me", text: "second" },
      { t: 1_000, kind: "speech", speaker: "them", text: "first" },
    ]);
    expect(text).toBe("them: first\nme: second");
  });
});
```

Append to `apps/desktop/src/main/ai/ask-session.test.ts` a case that seeds the fake event log with `[{t:2000,…"second"}, {t:1000,…"first"}]` and asserts the provider received a system/user payload whose transcript contains `"them: first\nme: second"` (follow the file's existing fake-provider pattern; capture `providerRequest.messages[0].content[0].text`).

- [ ] **Step 2: Run to verify they fail**

Run: `cd packages/overlay-core && bun run test -- thread-view event-log digest` and `cd apps/desktop && bun run test -- ask-session`
Expected: FAIL on the merge case (rows length 2), the `durationMs: "x"` case (currently `true`), and both ordering cases.

- [ ] **Step 3: Implement**

`session-context.ts` — change the `t` comment and add the field:

```ts
interface BaseSessionEvent {
  /**
   * Epoch milliseconds of the event's own moment (speech onset, screenshot
   * time, ask time). Not guaranteed monotonic across a log: a transcription
   * lands after the audio it describes, so a `speech` event can be appended
   * after a `screen` event with a later `t`. Consumers that care about order
   * sort by `t` (`thread-view.ts`, `transcript-md.ts`, `digest.ts`).
   */
  t: number;
}

export interface SpeechEvent extends BaseSessionEvent {
  kind: "speech";
  speaker: Speaker;
  text: string;
  /** How long the turn lasted, in ms (audio time). Absent on events written before this field existed. */
  durationMs?: number;
  echo?: true;
}
```

`event-log.ts` — in the `speech` case:

```ts
    case "speech":
      return (
        (record.speaker === "them" || record.speaker === "me") &&
        typeof record.text === "string" &&
        (record.echo === undefined || record.echo === true) &&
        (record.durationMs === undefined ||
          (typeof record.durationMs === "number" && Number.isFinite(record.durationMs)))
      );
```

`thread-view.ts` — in the `speech` case, compute the end once and use it in both branches:

```ts
      case "speech": {
        const eventEndedAt = event.t + (event.durationMs ?? 0);
        // ...existing sameSpeaker/sameEchoStatus/withinWindow...
        if (lastSpeech && sameSpeaker && sameEchoStatus && withinWindow) {
          rows[lastSpeechIndex] = {
            ...lastSpeech,
            text: `${lastSpeech.text} ${event.text}`.trim(),
            endedAt: Math.max(lastSpeech.endedAt, eventEndedAt),
          };
        } else {
          rows.push({ kind: "speech", speaker: event.speaker, text: event.text, startedAt: event.t, endedAt: eventEndedAt, echo: event.echo });
          lastSpeechIndex = rows.length - 1;
        }
        break;
      }
```

`digest.ts` `buildDigestTranscript` — sort first:

```ts
  const lines = [...events]
    .sort((a, b) => a.t - b.t)
    .filter(isSpeechEvent)
    .filter((event) => !event.echo)
    .map((event) => `${event.speaker}: ${event.text}`);
```

`apps/desktop/src/main/ai/ask-session.ts` `buildTranscript` — same `[...events].sort((a, b) => a.t - b.t)` before the filters.

- [ ] **Step 4: Run all tests**

Run: `cd packages/overlay-core && bun run test` then `cd apps/desktop && bun run test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/overlay-core apps/desktop/src/main/ai/ask-session.ts apps/desktop/src/main/ai/ask-session.test.ts
git commit -m "feat(overlay-core): speech events carry durationMs; transcript consumers sort by t

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

### Task 3: overlay-core — VAD flush through a frame boundary

Spec §1 "Flush", §2 `endReason: "flush"`, §7 "Ask cutoff and completeness".

**Files:**

- Modify: `packages/overlay-core/src/vad.ts`
- Test: `packages/overlay-core/src/vad.test.ts`

**Interfaces:**

- Produces: `VadSegmentEndReason = "silence" | "max-length" | "flush"`; `vadFlush(state, cutoffFrameIndexInclusive, config): VadStepResult` (pure); `VadChannel.flush(cutoffFrameIndexInclusive: number): (VadSegment & { channel }) | null`; `VadChannel.lastFrameIndex(): number` (−1 before any frame).

- [ ] **Step 1: Write the failing tests** (append to `vad.test.ts`, reusing its `frame`/`feed`/`range` helpers)

```ts
import { vadFlush } from "./vad";

describe("flush through a frame boundary (spec §1/§7)", () => {
  const loud = DEFAULT_VAD_CONFIG.onsetRmsThreshold * 2;

  it("emits the open segment up to and including the cutoff frame, keeps the rest open", () => {
    // Frames 0..9 are voice; onset confirms at frame 1 (2-frame confirm).
    const { state } = feed(createInitialVadState(), range(0, 9), loud);
    const result = vadFlush(state, 5);
    expect(result.completedSegment?.endReason).toBe("flush");
    expect(result.completedSegment?.endFrameIndex).toBe(5);
    expect(result.state.mode).toBe("speech");
    expect(result.state.segment?.startIndex).toBe(6);
    expect(result.state.segment?.frames.map((f) => f.index)).toEqual([6, 7, 8, 9]);
  });

  it("emits everything and returns to idle when the cutoff is at or past the last frame", () => {
    const { state } = feed(createInitialVadState(), range(0, 9), loud);
    const result = vadFlush(state, 9);
    expect(result.completedSegment?.endFrameIndex).toBe(9);
    expect(result.state.mode).toBe("idle");
    expect(result.state.segment).toBeNull();
  });

  it("returns null and leaves state untouched when idle", () => {
    const state = createInitialVadState();
    const result = vadFlush(state, 100);
    expect(result.completedSegment).toBeNull();
    expect(result.state).toBe(state);
  });

  it("returns null when the cutoff precedes the open segment entirely, keeping it open", () => {
    const { state } = feed(createInitialVadState(), range(0, 9), loud);
    const result = vadFlush(state, -1);
    expect(result.completedSegment).toBeNull();
    expect(result.state.mode).toBe("speech");
  });

  it("VadChannel.flush labels the segment and lastFrameIndex tracks pushes", () => {
    const channel = createVadChannel("mic");
    expect(channel.lastFrameIndex()).toBe(-1);
    for (let i = 0; i < 10; i += 1) channel.pushFrame(new Float32Array(8).fill(loud));
    expect(channel.lastFrameIndex()).toBe(9);
    const flushed = channel.flush(9);
    expect(flushed?.channel).toBe("mic");
    expect(flushed?.endReason).toBe("flush");
    expect(channel.flush(9)).toBeNull();
  });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd packages/overlay-core && bun run test -- vad`
Expected: FAIL — `vadFlush` not exported, `flush`/`lastFrameIndex` missing.

- [ ] **Step 3: Implement** in `vad.ts`

Change the end-reason type and add the reducer after `handleSpeechFrame`:

```ts
export type VadSegmentEndReason = "silence" | "max-length" | "flush";

/**
 * Pure flush: closes the open segment through `cutoffFrameIndexInclusive`
 * (spec §7's "explicit sample-position boundary", expressed in frames — a
 * frame is the VAD's unit; 20 ms at the shipped config). Frames after the
 * cutoff stay open as a new segment so audio after an Ask is never lost or
 * attributed to the wrong side of the boundary. Idle state, or a cutoff
 * before the segment started, flushes nothing.
 */
export function vadFlush(
  state: VadState,
  cutoffFrameIndexInclusive: number,
  config: VadConfig = DEFAULT_VAD_CONFIG,
): VadStepResult {
  if (state.mode !== "speech" || !state.segment) {
    return { state, completedSegment: null };
  }
  const frames = state.segment.frames;
  const emitted = frames.filter((entry) => entry.index <= cutoffFrameIndexInclusive);
  if (emitted.length === 0) {
    return { state, completedSegment: null };
  }
  const remainder = frames.filter((entry) => entry.index > cutoffFrameIndexInclusive);
  const completedSegment = buildSegment(emitted, "flush", config.frameDurationMs);
  if (remainder.length === 0) {
    return {
      state: { mode: "idle", ring: state.ring, consecutiveSilenceFrames: 0, segment: null },
      completedSegment,
    };
  }
  return {
    state: {
      mode: "speech",
      ring: state.ring,
      consecutiveSilenceFrames: countTrailingSilence(remainder, config.offsetRmsThreshold),
      segment: { startIndex: remainder[0]!.index, frames: remainder },
    },
    completedSegment,
  };
}
```

Extend `VadChannel` and `createVadChannel`:

```ts
export interface VadChannel {
  readonly channel: string;
  pushFrame(samples: Float32Array): (VadSegment & { channel: string }) | null;
  /** Closes the open segment through this frame index (inclusive) — spec §7's Ask cutoff. `null` when nothing is open at or before it. */
  flush(cutoffFrameIndexInclusive: number): (VadSegment & { channel: string }) | null;
  /** Index of the most recently pushed frame, −1 before the first push — the renderer records this at Ask activation as the cutoff. */
  lastFrameIndex(): number;
  reset(): void;
}

export function createVadChannel(channel: string, config: VadConfig = DEFAULT_VAD_CONFIG): VadChannel {
  let state = createInitialVadState();
  let nextIndex = 0;
  return {
    channel,
    pushFrame(samples) {
      const { state: nextState, completedSegment } = vadStep(state, { index: nextIndex, samples }, config);
      state = nextState;
      nextIndex += 1;
      return completedSegment ? { ...completedSegment, channel } : null;
    },
    flush(cutoffFrameIndexInclusive) {
      const { state: nextState, completedSegment } = vadFlush(state, cutoffFrameIndexInclusive, config);
      state = nextState;
      return completedSegment ? { ...completedSegment, channel } : null;
    },
    lastFrameIndex() {
      return nextIndex - 1;
    },
    reset() {
      state = createInitialVadState();
      nextIndex = 0;
    },
  };
}
```

- [ ] **Step 4: Run tests** — `cd packages/overlay-core && bun run test` → PASS (also `bun run bench` still runs).

- [ ] **Step 5: Commit**

```bash
git add packages/overlay-core/src/vad.ts packages/overlay-core/src/vad.test.ts
git commit -m "feat(overlay-core): VAD flush through a frame boundary for the Ask cutoff

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 4: overlay-core — transcription port and speech-event assembly

Spec §3 (port), §6 (`speechFromTranscription`).

**Files:**

- Create: `packages/overlay-core/src/transcription-port.ts`, `packages/overlay-core/src/speech-from-transcription.ts`
- Modify: `packages/overlay-core/package.json`, `tsdown.config.ts` (exports `./transcription-port`, `./speech-from-transcription`)
- Test: `packages/overlay-core/src/speech-from-transcription.test.ts`

**Interfaces:**

- Produces:

```ts
// transcription-port.ts
export interface TranscriptionSegmentResult { text: string; noSpeechProb: number | undefined }
export interface TranscriptionResponse { text: string; segments: TranscriptionSegmentResult[]; language: string | undefined }
export interface TranscriptionPort { transcribe(wavBytes: Uint8Array, signal?: AbortSignal): Promise<TranscriptionResponse> }

// speech-from-transcription.ts
export interface TranscribedSegmentInput {
  channel: "mic" | "system";
  startedAt: number; // epoch ms, audio onset
  closedAt: number;  // epoch ms, audio end
  response: TranscriptionResponse;
}
export function speechFromTranscription(
  input: TranscribedSegmentInput,
  recentThemTurns: readonly EchoCandidateTurn[],
  config?: { transcriptFilter?: TranscriptFilterConfig; echoFilter?: EchoFilterConfig },
): SpeechEvent | null
```

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from "vitest";
import { speechFromTranscription } from "./speech-from-transcription";
import type { TranscriptionResponse } from "./transcription-port";

const response = (segments: Array<{ text: string; noSpeechProb?: number }>): TranscriptionResponse => ({
  text: segments.map((s) => s.text).join(" "),
  segments: segments.map((s) => ({ text: s.text, noSpeechProb: s.noSpeechProb })),
  language: "en",
});

describe("speechFromTranscription", () => {
  it("labels mic as me and system as them, with t = onset and durationMs = audio length", () => {
    const me = speechFromTranscription(
      { channel: "mic", startedAt: 1_000, closedAt: 3_400, response: response([{ text: "hello there" }]) },
      [],
    );
    expect(me).toEqual({ t: 1_000, kind: "speech", speaker: "me", text: "hello there", durationMs: 2_400 });
    const them = speechFromTranscription(
      { channel: "system", startedAt: 5_000, closedAt: 6_000, response: response([{ text: "hi" }]) },
      [],
    );
    expect(them?.speaker).toBe("them");
  });

  it("drops hallucinated segments (no_speech_prob, bracketed tags, junk phrases) and joins the rest", () => {
    const event = speechFromTranscription(
      {
        channel: "system",
        startedAt: 0,
        closedAt: 1_000,
        response: response([
          { text: "[BLANK_AUDIO]" },
          { text: "Thank you for watching" },
          { text: "real words", noSpeechProb: 0.1 },
          { text: "ghost", noSpeechProb: 0.95 },
          { text: "more real" },
        ]),
      },
      [],
    );
    expect(event?.text).toBe("real words more real");
  });

  it("returns null when nothing survives", () => {
    expect(
      speechFromTranscription(
        { channel: "mic", startedAt: 0, closedAt: 500, response: response([{ text: "(music)" }]) },
        [],
      ),
    ).toBeNull();
  });

  it("flags a mic turn that echoes a recent them turn, never a them turn", () => {
    const phrase = "we can ship on friday if the security review passes";
    const flagged = speechFromTranscription(
      { channel: "mic", startedAt: 10_000, closedAt: 12_000, response: response([{ text: phrase }]) },
      [{ t: 4_000, speaker: "them", text: phrase }],
    );
    expect(flagged?.echo).toBe(true);
    const outsideWindow = speechFromTranscription(
      { channel: "mic", startedAt: 30_000, closedAt: 32_000, response: response([{ text: phrase }]) },
      [{ t: 4_000, speaker: "them", text: phrase }],
    );
    expect(outsideWindow?.echo).toBeUndefined();
    const them = speechFromTranscription(
      { channel: "system", startedAt: 10_000, closedAt: 12_000, response: response([{ text: phrase }]) },
      [{ t: 4_000, speaker: "them", text: phrase }],
    );
    expect(them?.echo).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run to verify they fail** — `cd packages/overlay-core && bun run test -- speech-from-transcription` → FAIL (module not found).

- [ ] **Step 3: Implement**

`transcription-port.ts`:

```ts
/**
 * The transcription port (spec §3). Product-owned, no SDK types — the same
 * role `provider-port.ts` plays for reasoning. `noSpeechProb` is Whisper's
 * own "this is not speech" probability, D25's filter input; it is never a
 * transcription-accuracy score and must not be renamed to look like one.
 */
export interface TranscriptionSegmentResult {
  text: string;
  noSpeechProb: number | undefined;
}

export interface TranscriptionResponse {
  text: string;
  segments: TranscriptionSegmentResult[];
  language: string | undefined;
}

export interface TranscriptionPort {
  /** `wavBytes` is always 16 kHz mono 16-bit (`wav.ts`). Aborting the signal must stop the request; a rejection is a transcription failure the caller counts. */
  transcribe(wavBytes: Uint8Array, signal?: AbortSignal): Promise<TranscriptionResponse>;
}
```

`speech-from-transcription.ts`:

```ts
import { DEFAULT_ECHO_FILTER_CONFIG, detectEcho, flagEcho, type EchoCandidateTurn, type EchoFilterConfig } from "./echo-filter";
import type { SpeechEvent } from "./session-context";
import { DEFAULT_TRANSCRIPT_FILTER_CONFIG, filterHallucination, type TranscriptFilterConfig } from "./transcript-filter";
import type { TranscriptionResponse } from "./transcription-port";

export interface TranscribedSegmentInput {
  channel: "mic" | "system";
  /** Epoch ms of the audio onset (pre-roll included) — becomes `t`. */
  startedAt: number;
  /** Epoch ms of the audio end, silence excluded — `durationMs = closedAt − startedAt`. */
  closedAt: number;
  response: TranscriptionResponse;
}

export interface SpeechFromTranscriptionConfig {
  transcriptFilter?: TranscriptFilterConfig;
  echoFilter?: EchoFilterConfig;
}

/**
 * One transcribed segment → at most one durable `speech` event (spec §6):
 * D25 hallucination filtering per Whisper segment, D6 channel labelling,
 * audio-time `t`/`durationMs`, and D23 echo flagging for the microphone
 * only. Pure: the caller supplies the recent `them` turns.
 */
export function speechFromTranscription(
  input: TranscribedSegmentInput,
  recentThemTurns: readonly EchoCandidateTurn[],
  config: SpeechFromTranscriptionConfig = {},
): SpeechEvent | null {
  const transcriptFilter = config.transcriptFilter ?? DEFAULT_TRANSCRIPT_FILTER_CONFIG;
  const echoFilter = config.echoFilter ?? DEFAULT_ECHO_FILTER_CONFIG;

  const kept = input.response.segments
    .filter((segment) => filterHallucination({ text: segment.text, noSpeechProb: segment.noSpeechProb }, transcriptFilter).keep)
    .map((segment) => segment.text.trim())
    .filter((text) => text.length > 0);
  if (kept.length === 0) return null;

  const event: SpeechEvent = {
    t: input.startedAt,
    kind: "speech",
    speaker: input.channel === "mic" ? "me" : "them",
    text: kept.join(" "),
    durationMs: Math.max(0, input.closedAt - input.startedAt),
  };
  if (event.speaker !== "me") return event;

  const result = detectEcho({ t: event.t, speaker: "me", text: event.text }, recentThemTurns, echoFilter);
  return result.isEcho ? flagEcho(event, result) : event;
}
```

Check `flagEcho`'s signature in `echo-filter.ts:112` (`flagEcho(event: SpeechEvent, result: EchoDetectionResult): SpeechEvent`) — it returns a copy with `echo: true`; `detectEcho` already applies `windowMs` relative to the candidate's `t`. Register both new subpaths in `package.json` (`exports` and `publishConfig.exports`) and `tsdown.config.ts`.

- [ ] **Step 4: Run tests** — `cd packages/overlay-core && bun run test` → PASS (`no-electron-dependency.test.ts` included).

- [ ] **Step 5: Commit**

```bash
git add packages/overlay-core
git commit -m "feat(overlay-core): transcription port and speech-event assembly from a transcribed segment

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 5: overlay-core — word error rate

Spec "Benchmark harness" (`accuracy` mode).

**Files:**

- Create: `packages/overlay-core/src/wer.ts`; export `./wer` in `package.json` + `tsdown.config.ts`
- Test: `packages/overlay-core/src/wer.test.ts`

**Interfaces:**

- Produces: `tokenizeForWer(text: string): string[]`, `wordErrorRate(reference: string, hypothesis: string): { wer: number; substitutions: number; deletions: number; insertions: number; referenceWords: number }`.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from "vitest";
import { tokenizeForWer, wordErrorRate } from "./wer";

describe("wordErrorRate", () => {
  it("is 0 for an identical transcript, case- and punctuation-insensitive", () => {
    expect(wordErrorRate("We can ship on Friday.", "we can ship on friday").wer).toBe(0);
  });
  it("counts substitutions, deletions and insertions", () => {
    const r = wordErrorRate("we can ship on friday", "we cannot ship friday now");
    expect(r).toEqual({ wer: 3 / 5, substitutions: 1, deletions: 1, insertions: 1, referenceWords: 5 });
  });
  it("tokenizes on unicode letters/digits keeping apostrophes", () => {
    expect(tokenizeForWer("Don't — stop; 42!")).toEqual(["don't", "stop", "42"]);
  });
  it("treats an empty reference as wer 0 when hypothesis is empty, 1 otherwise", () => {
    expect(wordErrorRate("", "").wer).toBe(0);
    expect(wordErrorRate("", "noise").wer).toBe(1);
  });
});
```

- [ ] **Step 2: Run to verify failure** — `bun run test -- wer` → FAIL.

- [ ] **Step 3: Implement** `wer.ts`

```ts
/** Word error rate via word-level Levenshtein alignment — the benchmark's accuracy metric (spec "Benchmark harness"). Pure. */
const WORD_PATTERN = /[\p{L}\p{N}']+/gu;

export function tokenizeForWer(text: string): string[] {
  return (text.toLowerCase().match(WORD_PATTERN) ?? []).map((w) => w.replace(/^'+|'+$/g, "")).filter(Boolean);
}

export interface WerResult {
  wer: number;
  substitutions: number;
  deletions: number;
  insertions: number;
  referenceWords: number;
}

export function wordErrorRate(reference: string, hypothesis: string): WerResult {
  const ref = tokenizeForWer(reference);
  const hyp = tokenizeForWer(hypothesis);
  const rows = ref.length + 1;
  const cols = hyp.length + 1;
  // cost[i][j] = { d, s, del, ins } for ref[0..i) vs hyp[0..j)
  const cost: Array<Array<{ d: number; s: number; del: number; ins: number }>> = [];
  for (let i = 0; i < rows; i += 1) {
    cost.push([]);
    for (let j = 0; j < cols; j += 1) {
      if (i === 0) cost[i]!.push({ d: j, s: 0, del: 0, ins: j });
      else if (j === 0) cost[i]!.push({ d: i, s: 0, del: i, ins: 0 });
      else {
        const same = ref[i - 1] === hyp[j - 1];
        const sub = cost[i - 1]![j - 1]!;
        const del = cost[i - 1]![j]!;
        const ins = cost[i]![j - 1]!;
        const candidates = [
          { d: sub.d + (same ? 0 : 1), s: sub.s + (same ? 0 : 1), del: sub.del, ins: sub.ins },
          { d: del.d + 1, s: del.s, del: del.del + 1, ins: del.ins },
          { d: ins.d + 1, s: ins.s, del: ins.del, ins: ins.ins + 1 },
        ];
        candidates.sort((a, b) => a.d - b.d);
        cost[i]!.push(candidates[0]!);
      }
    }
  }
  const best = cost[ref.length]![hyp.length]!;
  const wer = ref.length === 0 ? (hyp.length === 0 ? 0 : 1) : best.d / ref.length;
  return { wer, substitutions: best.s, deletions: best.del, insertions: best.ins, referenceWords: ref.length };
}
```

- [ ] **Step 4: Run tests** → PASS. **Step 5: Commit** `feat(overlay-core): word error rate helper for the transcription benchmark`.

---

### Task 6: desktop — shared contracts, IPC channels, preload, fake API

Spec §2 (IPC contract), §7 (Ask cutoff), "Ask cutoff and completeness". Everything later in both processes compiles against these names.

**Files:**

- Create: `apps/desktop/src/shared/types/transcription.ts`
- Modify: `apps/desktop/src/shared/types/ipc.ts`, `electron-api.ts`, `index.ts`, `ask.ts`; `apps/desktop/src/preload/index.ts`; `apps/desktop/src/renderer/src/test/fake-api.ts`
- Test: `apps/desktop/src/shared/types/transcription.test.ts` (guards only)

**Interfaces (produced, verbatim):**

`src/shared/types/transcription.ts`:

```ts
import type { CaptureChannel } from "./capture";

export const TRANSCRIPTION_ENGINE_STATUSES = ["stopped", "preparing", "ready", "error"] as const;
export type TranscriptionEngineStatus = (typeof TRANSCRIPTION_ENGINE_STATUSES)[number];

export const SEGMENT_END_REASONS = ["silence", "max-length", "flush"] as const;
export type SegmentEndReason = (typeof SEGMENT_END_REASONS)[number];

export const SEGMENT_SAMPLE_RATE = 16000 as const;

/** One closed VAD segment, renderer → main (spec §2). */
export interface SubmittedSegment {
  sessionId: string;
  engineRunId: string;
  channel: CaptureChannel;
  /** Monotonic within one run and channel. */
  sequence: number;
  /** Sample positions in the run's capture clock; end exclusive. */
  startSample: number;
  endSample: number;
  /** Epoch ms of the audio onset (pre-roll included). */
  startedAt: number;
  /** Epoch ms of the audio end (VAD-trimmed silence excluded). Not detection time. */
  closedAt: number;
  /** Epoch ms when the engine emitted the segment, after any silence-confirmation wait. */
  emittedAt: number;
  endReason: SegmentEndReason;
  sampleRate: typeof SEGMENT_SAMPLE_RATE;
  /** Little-endian 16-bit mono PCM. */
  pcm16: Uint8Array;
}

export interface SubmitSegmentResult {
  accepted: boolean;
  reason?: string;
}

export interface TranscriptionEngineState {
  status: TranscriptionEngineStatus;
  engineRunId: string | null;
  modelId: string;
  detail: string | null;
  /** Accepted, not yet transcribed, excluding the one in flight. */
  queueDepth: number;
  inFlight: boolean;
  /** Reported by the capture owner; open audio is not in queueDepth. */
  speakingChannels: CaptureChannel[];
  droppedCount: number;
}

/** Frozen at Ask activation in the renderer (spec §7): the last VAD frame index received per channel, and the wall clock at that instant. */
export interface CaptureCutoff {
  atEpochMs: number;
  lastFrameIndexByChannel: Record<CaptureChannel, number | null>;
}

export interface FlushRequest {
  requestId: string;
  sessionId: string;
  engineRunId: string;
  /** `null` means "now, as received" — only for an Ask that did not originate in the capture owner. */
  cutoff: CaptureCutoff | null;
}

export interface FlushComplete {
  requestId: string;
  sessionId: string;
  engineRunId: string;
  /** Last submitted sequence per channel after the flush; `null` when that channel submitted nothing yet. */
  lastSequenceByChannel: Record<CaptureChannel, number | null>;
}

export interface CaptureStateReport {
  sessionId: string;
  engineRunId: string;
  speakingChannels: CaptureChannel[];
  captureErrors: Record<CaptureChannel, string | null>;
}

/** Test/benchmark only: main hands the renderer decoded fixture audio to feed the VAD instead of a microphone (env-gated, see `replay-fixtures.ts`). */
export interface ReplayFixture {
  channel: CaptureChannel;
  sampleRate: typeof SEGMENT_SAMPLE_RATE;
  pcm16: Uint8Array;
}

export function isSegmentEndReason(value: unknown): value is SegmentEndReason {
  return typeof value === "string" && (SEGMENT_END_REASONS as readonly string[]).includes(value);
}
```

`ipc.ts` additions (inside `IPC_CHANNELS`):

```ts
  /** Live transcription (docs/specs/2026-09-04-live-transcription-pipeline-design.md §2). */
  transcriptionSubmitSegment: "transcription:submit-segment",
  transcriptionGetState: "transcription:get-state",
  /** main -> all windows, broadcast on every engine state change. */
  transcriptionStateChanged: "transcription:state-changed",
  /** main -> capture owner: flush open audio through a cutoff (Ask). */
  transcriptionFlushRequest: "transcription:flush-request",
  /** capture owner -> main: the flush's last submitted sequence per channel. */
  transcriptionFlushComplete: "transcription:flush-complete",
  /** capture owner -> main: which channels currently have open audio, and real capture errors. */
  transcriptionReportCaptureState: "transcription:report-capture-state",
  /** Test/benchmark only — empty unless the replay env vars are set. */
  transcriptionGetReplayFixtures: "transcription:get-replay-fixtures",
  /** Ask's "recent speech still processing" decision: wait / proceed / cancel. */
  askResolvePending: "ask:resolve-pending",
```

`ask.ts` changes:

```ts
import type { CaptureCutoff } from "./transcription";

export interface AskRequest {
  profileSlug: string;
  question: string;
  imageRef?: string | null;
  /** Frozen by the capture owner at activation (spec §7). `null`/omitted: no capture owner (main waits nothing). */
  captureCutoff?: CaptureCutoff | null;
}

export type AskPendingDecision = "wait" | "proceed" | "cancel";

export type AskStreamEvent =
  | ProviderStreamEvent
  | { type: "refused"; reason: string }
  /** The 3 s preparation limit expired (or pre-cutoff work was lost): the renderer must answer with `ask.resolvePending`. */
  | { type: "context-incomplete"; pendingSegments: number; reason: string }
  | { type: "cancelled" };
```

`electron-api.ts` additions:

```ts
  ask: {
    ask(request: AskRequest): Promise<AskStartResult>;
    onChunk(listener: (payload: { askId: string; event: AskStreamEvent }) => void): () => void;
    /** Answers a `context-incomplete` event for that ask. */
    resolvePending(askId: string, decision: AskPendingDecision): Promise<void>;
  };
  transcription: {
    submitSegment(segment: SubmittedSegment): Promise<SubmitSegmentResult>;
    getState(): Promise<TranscriptionEngineState>;
    onStateChanged(listener: (state: TranscriptionEngineState) => void): () => void;
    onFlushRequest(listener: (request: FlushRequest) => void): () => void;
    flushComplete(reply: FlushComplete): Promise<void>;
    reportCaptureState(report: CaptureStateReport): Promise<void>;
    getReplayFixtures(): Promise<ReplayFixture[]>;
  };
```

- [ ] **Step 1: Write the failing guard test** `src/shared/types/transcription.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { SEGMENT_END_REASONS, isSegmentEndReason } from "./transcription";

describe("transcription contracts", () => {
  it("recognises exactly the three end reasons", () => {
    expect(SEGMENT_END_REASONS).toEqual(["silence", "max-length", "flush"]);
    expect(isSegmentEndReason("flush")).toBe(true);
    expect(isSegmentEndReason("timeout")).toBe(false);
  });
});
```

- [ ] **Step 2: Run** `cd apps/desktop && bun run test -- transcription` → FAIL (module not found).

- [ ] **Step 3: Implement** the files above; re-export from `index.ts`:

```ts
export { SEGMENT_END_REASONS, SEGMENT_SAMPLE_RATE, TRANSCRIPTION_ENGINE_STATUSES, isSegmentEndReason } from "./transcription";
export type { CaptureCutoff, CaptureStateReport, FlushComplete, FlushRequest, ReplayFixture, SegmentEndReason, SubmitSegmentResult, SubmittedSegment, TranscriptionEngineState, TranscriptionEngineStatus } from "./transcription";
export type { AskPendingDecision } from "./ask";
```

Preload (`src/preload/index.ts`), add inside `ask` and a new `transcription` block, following the file's exact listener-wrapping pattern:

```ts
    resolvePending: (askId: string, decision: AskPendingDecision) =>
      ipcRenderer.invoke(IPC_CHANNELS.askResolvePending, { askId, decision }),
  // ...
  transcription: {
    submitSegment: (segment: SubmittedSegment) =>
      ipcRenderer.invoke(IPC_CHANNELS.transcriptionSubmitSegment, segment),
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.transcriptionGetState),
    onStateChanged: (listener: (state: TranscriptionEngineState) => void) => {
      const handler = (_event: unknown, state: TranscriptionEngineState): void => listener(state);
      ipcRenderer.on(IPC_CHANNELS.transcriptionStateChanged, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.transcriptionStateChanged, handler);
    },
    onFlushRequest: (listener: (request: FlushRequest) => void) => {
      const handler = (_event: unknown, request: FlushRequest): void => listener(request);
      ipcRenderer.on(IPC_CHANNELS.transcriptionFlushRequest, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.transcriptionFlushRequest, handler);
    },
    flushComplete: (reply: FlushComplete) =>
      ipcRenderer.invoke(IPC_CHANNELS.transcriptionFlushComplete, reply),
    reportCaptureState: (report: CaptureStateReport) =>
      ipcRenderer.invoke(IPC_CHANNELS.transcriptionReportCaptureState, report),
    getReplayFixtures: () => ipcRenderer.invoke(IPC_CHANNELS.transcriptionGetReplayFixtures),
  },
```

Fake API (`src/renderer/src/test/fake-api.ts`) — add to `initial`: `transcriptionState?: Partial<TranscriptionEngineState>`, `replayFixtures?: ReplayFixture[]`; add to the returned state: `submittedSegments: SubmittedSegment[]`, `flushCompletes: FlushComplete[]`, `captureStateReports: CaptureStateReport[]`, `resolvePendingCalls: { askId: string; decision: AskPendingDecision }[]`, `emitTranscriptionState(state)`, `emitFlushRequest(request)`; and implement:

```ts
    transcription: {
      submitSegment: async (segment) => {
        state.submittedSegments = [...state.submittedSegments, segment];
        return { accepted: true };
      },
      getState: async () => state.transcriptionState,
      onStateChanged: (listener) => { transcriptionStateListeners.add(listener); return () => transcriptionStateListeners.delete(listener); },
      onFlushRequest: (listener) => { flushRequestListeners.add(listener); return () => flushRequestListeners.delete(listener); },
      flushComplete: async (reply) => { state.flushCompletes = [...state.flushCompletes, reply]; },
      reportCaptureState: async (report) => { state.captureStateReports = [...state.captureStateReports, report]; },
      getReplayFixtures: async () => initial.replayFixtures ?? [],
    },
```

with `state.transcriptionState` defaulting to `{ status: "stopped", engineRunId: null, modelId: "large-v3-turbo", detail: null, queueDepth: 0, inFlight: false, speakingChannels: [], droppedCount: 0, ...initial.transcriptionState }`, and `ask.resolvePending: async (askId, decision) => { state.resolvePendingCalls = [...state.resolvePendingCalls, { askId, decision }]; }`.

- [ ] **Step 4: Type-check and test** — `cd apps/desktop && bun run check-types && bun run test` → PASS (existing renderer tests still compile against the extended `DesktopApi`).

- [ ] **Step 5: Commit** `feat(desktop): transcription IPC contracts, preload namespace and fake API`.

---

### Task 7: main — runtime locator (the Plan 2 seam)

Spec §5. **Merging this and later tasks requires ADR-0012 accepted.**

**Files:**

- Create: `apps/desktop/src/main/transcription/runtime-locator.ts`
- Test: `apps/desktop/src/main/transcription/runtime-locator.test.ts`

**Interfaces:**

- Produces:

```ts
export const WHISPER_SERVER_VERSION = "v1.9.2";
export const DEFAULT_WHISPER_MODEL_ID = "large-v3-turbo";
export type RuntimeResolution =
  | { ok: true; binaryPath: string; modelPath: string; modelId: string }
  | { ok: false; missing: Array<{ what: "binary" | "model"; expectedPath: string }>; instructions: string };
export function whisperBinaryPath(userData: string): string;
export function whisperModelPath(userData: string, modelId: string): string;
export function setupInstructions(userData: string, modelId: string): string;
export async function resolveWhisperRuntime(userData: string, modelId: string): Promise<RuntimeResolution>;
```

- [ ] **Step 1: Write the failing test**

```ts
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveWhisperRuntime, whisperBinaryPath, whisperModelPath } from "./runtime-locator";

let userData: string;
beforeEach(async () => { userData = await mkdtemp(join(tmpdir(), "runtime-locator-")); });
afterEach(async () => { await rm(userData, { recursive: true, force: true }); });

describe("resolveWhisperRuntime", () => {
  it("reports both paths missing with the setup command when nothing is installed", async () => {
    const result = await resolveWhisperRuntime(userData, "large-v3-turbo");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.missing.map((m) => m.what)).toEqual(["binary", "model"]);
    expect(result.missing[0]!.expectedPath).toBe(join(userData, "runtimes", "whisper-server", "v1.9.2", "whisper-server"));
    expect(result.missing[1]!.expectedPath).toBe(join(userData, "models", "whisper", "ggml-large-v3-turbo.bin"));
    expect(result.instructions).toContain("setup-local-runtimes.sh");
    expect(result.instructions).toContain("--model large-v3-turbo");
  });

  it("resolves when both files exist, naming the model by whisper.cpp convention", async () => {
    await mkdir(join(userData, "runtimes", "whisper-server", "v1.9.2"), { recursive: true });
    await writeFile(whisperBinaryPath(userData), "");
    await mkdir(join(userData, "models", "whisper"), { recursive: true });
    await writeFile(whisperModelPath(userData, "small.en"), "");
    const result = await resolveWhisperRuntime(userData, "small.en");
    expect(result).toEqual({ ok: true, binaryPath: whisperBinaryPath(userData), modelPath: whisperModelPath(userData, "small.en"), modelId: "small.en" });
  });

  it("rejects a model id that could escape the models directory", async () => {
    await expect(resolveWhisperRuntime(userData, "../evil")).rejects.toThrow(/model id/);
  });
});
```

- [ ] **Step 2: Run** `bun run test -- runtime-locator` → FAIL.

- [ ] **Step 3: Implement**

```ts
import { access } from "node:fs/promises";
import { join } from "node:path";

/**
 * Where the app looks for the local transcription runtime (spec §5; ADR-0012
 * Stage 1). Fixed layout under `userData`; never `PATH`, never a package
 * manager. Plan 2 replaces this function's body with catalog resolution and
 * download — its signature and return type stay.
 */
export const WHISPER_SERVER_VERSION = "v1.9.2";
export const DEFAULT_WHISPER_MODEL_ID = "large-v3-turbo";

const MODEL_ID_PATTERN = /^[a-z0-9][a-z0-9.\-]*$/i;

export type RuntimeResolution =
  | { ok: true; binaryPath: string; modelPath: string; modelId: string }
  | { ok: false; missing: Array<{ what: "binary" | "model"; expectedPath: string }>; instructions: string };

export function whisperBinaryPath(userData: string): string {
  return join(userData, "runtimes", "whisper-server", WHISPER_SERVER_VERSION, "whisper-server");
}

export function whisperModelPath(userData: string, modelId: string): string {
  return join(userData, "models", "whisper", `ggml-${modelId}.bin`);
}

export function setupInstructions(userData: string, modelId: string): string {
  return [
    "Local Whisper is not installed for this app yet. From the repository root run:",
    `  bash apps/desktop/scripts/setup-local-runtimes.sh --user-data "${userData}" --model ${modelId}`,
    "It builds whisper-server from the pinned whisper.cpp tag and places the model file (see docs/adr/0012-local-runtime-binaries.md).",
  ].join("\n");
}

async function exists(path: string): Promise<boolean> {
  try { await access(path); return true; } catch { return false; }
}

export async function resolveWhisperRuntime(userData: string, modelId: string): Promise<RuntimeResolution> {
  if (!MODEL_ID_PATTERN.test(modelId)) throw new Error(`runtime-locator: invalid model id "${modelId}"`);
  const binaryPath = whisperBinaryPath(userData);
  const modelPath = whisperModelPath(userData, modelId);
  const missing: Array<{ what: "binary" | "model"; expectedPath: string }> = [];
  if (!(await exists(binaryPath))) missing.push({ what: "binary", expectedPath: binaryPath });
  if (!(await exists(modelPath))) missing.push({ what: "model", expectedPath: modelPath });
  if (missing.length > 0) return { ok: false, missing, instructions: setupInstructions(userData, modelId) };
  return { ok: true, binaryPath, modelPath, modelId };
}
```

- [ ] **Step 4: Run** → PASS. **Step 5: Commit** `feat(desktop): whisper runtime locator with fixed userData layout`.

---

### Task 8: main — whisper-server process lifecycle

Spec §4 (spawn, `/health`, shutdown, record file, orphan identity). The tests use a fake executable: a small Node script that behaves like `whisper-server` for `/health` and `/inference`, so nothing here needs the real binary.

**Files:**

- Create: `apps/desktop/src/main/transcription/whisper-process.ts`, `apps/desktop/src/main/transcription/__fixtures__/fake-whisper-server.cjs`
- Test: `apps/desktop/src/main/transcription/whisper-process.test.ts`

**Interfaces:**

- Produces:

```ts
export interface WhisperProcessHandle {
  readonly pid: number;
  readonly port: number;
  readonly baseUrl: string;          // `http://127.0.0.1:${port}`
  readonly exited: Promise<number | null>;
  stop(): Promise<void>;             // SIGTERM, SIGKILL after killGraceMs
}
export interface StartWhisperServerOptions {
  binaryPath: string; modelPath: string; userData: string; engineRunId: string;
  threads?: number;                  // default 4
  readinessTimeoutMs?: number;       // default 60_000
  pollIntervalMs?: number;           // default 250
  killGraceMs?: number;              // default 3_000
  /** Test seam: run `command.file` with `command.argsPrefix` before whisper's own args (e.g. node + fixture script). */
  command?: { file: string; argsPrefix: string[] };
  fetchImpl?: typeof fetch; findFreePort?: () => Promise<number>; now?: () => number;
}
export async function startWhisperServer(options: StartWhisperServerOptions): Promise<WhisperProcessHandle>;
export function whisperRecordPath(userData: string): string;   // <userData>/runtimes/whisper-server.json
export interface OrphanCleanupDeps { psCommand?: (pid: number) => Promise<string | null>; psStartTime?: (pid: number) => Promise<string | null>; listeningPid?: (port: number) => Promise<number | null>; kill?: (pid: number, signal: NodeJS.Signals) => boolean; isAlive?: (pid: number) => boolean }
export async function cleanupOrphanedWhisperServer(userData: string, deps?: OrphanCleanupDeps): Promise<"killed" | "skipped" | "none">;
export async function findFreePort(): Promise<number>;
```

- [ ] **Step 1: Create the fake executable** `__fixtures__/fake-whisper-server.cjs`

```js
// A stand-in for whisper-server used only by tests: same flags we pass the
// real binary, /health 503 for FAKE_LOADING_MS then 200, /inference echoes
// a scripted verbose_json. Never reads any model file.
const http = require("node:http");
const args = process.argv.slice(2);
const port = Number(args[args.indexOf("--port") + 1]);
const host = args[args.indexOf("--host") + 1] || "127.0.0.1";
const loadingMs = Number(process.env.FAKE_LOADING_MS || "300");
const startedAt = Date.now();
const server = http.createServer((req, res) => {
  if (req.url === "/health") {
    const ready = Date.now() - startedAt >= loadingMs;
    res.writeHead(ready ? 200 : 503, { "content-type": "application/json" });
    res.end(JSON.stringify(ready ? { status: "ok" } : { status: "loading model" }));
    return;
  }
  if (req.url === "/inference" && req.method === "POST") {
    let body = [];
    req.on("data", (c) => body.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(body).toString("latin1");
      const language = /name="language"\r\n\r\n([^\r]+)/.exec(raw)?.[1] ?? null;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({
        text: process.env.FAKE_TEXT || "hello from fake",
        language: language === "auto" ? "en" : language,
        segments: [{ id: 0, text: process.env.FAKE_TEXT || "hello from fake", no_speech_prob: Number(process.env.FAKE_NO_SPEECH || "0.05") }],
        received: { language, bytes: raw.length },
      }));
    });
    return;
  }
  res.writeHead(404); res.end();
});
server.listen(port, host);
process.on("SIGTERM", () => { server.close(); process.exit(0); });
```

- [ ] **Step 2: Write the failing tests** `whisper-process.test.ts`

```ts
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupOrphanedWhisperServer, startWhisperServer, whisperRecordPath } from "./whisper-process";

const FIXTURE = join(__dirname, "__fixtures__", "fake-whisper-server.cjs");
let userData: string;
beforeEach(async () => { userData = await mkdtemp(join(tmpdir(), "whisper-process-")); });
afterEach(async () => { await rm(userData, { recursive: true, force: true }); });

const base = () => ({
  binaryPath: FIXTURE, modelPath: "/dev/null", userData, engineRunId: "run-1",
  command: { file: process.execPath, argsPrefix: [FIXTURE] },
});

describe("startWhisperServer", () => {
  it("resolves only once /health returns 200, exposes baseUrl, and writes the record file", async () => {
    const handle = await startWhisperServer({ ...base(), pollIntervalMs: 20 });
    try {
      const health = await fetch(`${handle.baseUrl}/health`);
      expect(health.status).toBe(200);
      const record = JSON.parse(await readFile(whisperRecordPath(userData), "utf8"));
      expect(record).toMatchObject({ pid: handle.pid, port: handle.port, binaryPath: FIXTURE, engineRunId: "run-1", ownerPid: process.pid });
      expect(typeof record.childStartTime).toBe("string");
    } finally { await handle.stop(); }
  });

  it("stop() terminates the child and removes the record", async () => {
    const handle = await startWhisperServer({ ...base(), pollIntervalMs: 20 });
    await handle.stop();
    await expect(handle.exited).resolves.not.toBeUndefined();
    await expect(readFile(whisperRecordPath(userData), "utf8")).rejects.toThrow();
  });

  it("gives up after readinessTimeoutMs with the stderr tail and kills the child", async () => {
    process.env.FAKE_LOADING_MS = "5000";
    try {
      await expect(startWhisperServer({ ...base(), readinessTimeoutMs: 300, pollIntervalMs: 20 })).rejects.toThrow(/not ready after 300 ms/);
    } finally { delete process.env.FAKE_LOADING_MS; }
  });

  it("rejects when the child exits before becoming ready", async () => {
    await expect(startWhisperServer({ ...base(), command: { file: process.execPath, argsPrefix: ["-e", "process.exit(3)"] }, pollIntervalMs: 20 })).rejects.toThrow(/exited with code 3/);
  });
});

describe("cleanupOrphanedWhisperServer", () => {
  it("returns none without a record", async () => {
    expect(await cleanupOrphanedWhisperServer(userData)).toBe("none");
  });

  it("kills only when pid, executable, start time and port owner all match and the owner is gone", async () => {
    const { writeFile, mkdir } = await import("node:fs/promises");
    await mkdir(join(userData, "runtimes"), { recursive: true });
    const record = { pid: 4242, port: 5555, binaryPath: "/x/whisper-server", engineRunId: "old", spawnedAt: 1, ownerPid: 999999, ownerStartTime: "Mon", childStartTime: "Tue" };
    await writeFile(whisperRecordPath(userData), JSON.stringify(record));
    const kill = vi.fn(() => true);
    const deps = {
      isAlive: (pid: number) => pid === 4242,
      psCommand: async (pid: number) => (pid === 4242 ? "/x/whisper-server -m model --port 5555" : null),
      psStartTime: async (pid: number) => (pid === 4242 ? "Tue" : null),
      listeningPid: async (port: number) => (port === 5555 ? 4242 : null),
      kill,
    };
    expect(await cleanupOrphanedWhisperServer(userData, deps)).toBe("killed");
    expect(kill).toHaveBeenCalledWith(4242, "SIGTERM");
    await expect(readFile(whisperRecordPath(userData), "utf8")).rejects.toThrow();
  });

  it("refuses when the start time differs (pid reused) and keeps the record for diagnosis", async () => {
    const { writeFile, mkdir } = await import("node:fs/promises");
    await mkdir(join(userData, "runtimes"), { recursive: true });
    await writeFile(whisperRecordPath(userData), JSON.stringify({ pid: 4242, port: 5555, binaryPath: "/x/whisper-server", engineRunId: "old", spawnedAt: 1, ownerPid: 999999, ownerStartTime: "Mon", childStartTime: "Tue" }));
    const kill = vi.fn(() => true);
    const result = await cleanupOrphanedWhisperServer(userData, { isAlive: () => true, psCommand: async () => "/x/whisper-server", psStartTime: async () => "Wed", listeningPid: async () => 4242, kill });
    expect(result).toBe("skipped");
    expect(kill).not.toHaveBeenCalled();
    await expect(readFile(whisperRecordPath(userData), "utf8")).resolves.toContain("4242");
  });

  it("refuses while the recorded owner process is still alive with the same start time", async () => {
    const { writeFile, mkdir } = await import("node:fs/promises");
    await mkdir(join(userData, "runtimes"), { recursive: true });
    await writeFile(whisperRecordPath(userData), JSON.stringify({ pid: 4242, port: 5555, binaryPath: "/x/whisper-server", engineRunId: "old", spawnedAt: 1, ownerPid: 777, ownerStartTime: "Mon", childStartTime: "Tue" }));
    const kill = vi.fn(() => true);
    const result = await cleanupOrphanedWhisperServer(userData, { isAlive: () => true, psCommand: async () => "/x/whisper-server", psStartTime: async (pid) => (pid === 777 ? "Mon" : "Tue"), listeningPid: async () => 4242, kill });
    expect(result).toBe("skipped");
  });
});
```

- [ ] **Step 3: Run** `bun run test -- whisper-process` → FAIL (module not found).

- [ ] **Step 4: Implement** `whisper-process.ts`

```ts
import { execFile, spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface WhisperProcessHandle {
  readonly pid: number;
  readonly port: number;
  readonly baseUrl: string;
  readonly exited: Promise<number | null>;
  stop(): Promise<void>;
}

export interface StartWhisperServerOptions {
  binaryPath: string;
  modelPath: string;
  userData: string;
  engineRunId: string;
  threads?: number;
  readinessTimeoutMs?: number;
  pollIntervalMs?: number;
  killGraceMs?: number;
  command?: { file: string; argsPrefix: string[] };
  fetchImpl?: typeof fetch;
  findFreePort?: () => Promise<number>;
  now?: () => number;
}

interface WhisperRecord {
  pid: number; port: number; binaryPath: string; engineRunId: string; spawnedAt: number;
  ownerPid: number; ownerStartTime: string | null; childStartTime: string | null;
}

export function whisperRecordPath(userData: string): string {
  return join(userData, "runtimes", "whisper-server.json");
}

export async function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

/** `ps -o lstart=` — the OS start time is the identity that survives PID reuse (spec §4). `null` when the process is gone. */
async function psStartTime(pid: number): Promise<string | null> {
  try { return (await execFileAsync("ps", ["-o", "lstart=", "-p", String(pid)])).stdout.trim() || null; } catch { return null; }
}
async function psCommand(pid: number): Promise<string | null> {
  try { return (await execFileAsync("ps", ["-o", "command=", "-p", String(pid)])).stdout.trim() || null; } catch { return null; }
}
async function listeningPid(port: number): Promise<number | null> {
  try {
    const { stdout } = await execFileAsync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"]);
    const first = stdout.trim().split("\n")[0];
    return first ? Number(first) : null;
  } catch { return null; }
}
function isAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

export async function startWhisperServer(options: StartWhisperServerOptions): Promise<WhisperProcessHandle> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const port = await (options.findFreePort ?? findFreePort)();
  const readinessTimeoutMs = options.readinessTimeoutMs ?? 60_000;
  const pollIntervalMs = options.pollIntervalMs ?? 250;
  const killGraceMs = options.killGraceMs ?? 3_000;
  const whisperArgs = ["-m", options.modelPath, "--host", "127.0.0.1", "--port", String(port), "-t", String(options.threads ?? 4)];
  const file = options.command?.file ?? options.binaryPath;
  const args = [...(options.command?.argsPrefix ?? []), ...whisperArgs];

  const child = spawn(file, args, { stdio: ["ignore", "ignore", "pipe"] });
  const stderrTail: string[] = [];
  child.stderr?.on("data", (chunk: Buffer) => {
    stderrTail.push(chunk.toString("utf8"));
    while (stderrTail.length > 20) stderrTail.shift();
  });
  const exited = new Promise<number | null>((resolve) => child.once("exit", (code) => resolve(code)));
  const pid = child.pid;
  if (pid === undefined) throw new Error("whisper-process: spawn produced no pid");

  const recordPath = whisperRecordPath(options.userData);
  await mkdir(dirname(recordPath), { recursive: true });
  const record: WhisperRecord = {
    pid, port, binaryPath: options.binaryPath, engineRunId: options.engineRunId, spawnedAt: now(),
    ownerPid: process.pid, ownerStartTime: await psStartTime(process.pid), childStartTime: await psStartTime(pid),
  };
  await writeFile(recordPath, JSON.stringify(record, null, 2));

  const baseUrl = `http://127.0.0.1:${port}`;
  let exitedEarly: number | null | undefined;
  void exited.then((code) => { exitedEarly = code; });

  const stop = async (): Promise<void> => {
    if (exitedEarly === undefined) {
      child.kill("SIGTERM");
      const timer = new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), killGraceMs));
      if ((await Promise.race([exited, timer])) === "timeout") child.kill("SIGKILL");
      await exited;
    }
    const current = await readFile(recordPath, "utf8").then((raw) => JSON.parse(raw) as WhisperRecord).catch(() => null);
    if (current?.engineRunId === options.engineRunId) await rm(recordPath, { force: true });
  };

  const deadline = now() + readinessTimeoutMs;
  while (now() < deadline) {
    if (exitedEarly !== undefined) {
      await stop();
      throw new Error(`whisper-process: exited with code ${exitedEarly} before ready\n${stderrTail.join("")}`);
    }
    try {
      const response = await fetchImpl(`${baseUrl}/health`);
      if (response.status === 200) return { pid, port, baseUrl, exited, stop };
    } catch { /* not listening yet */ }
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }
  await stop();
  throw new Error(`whisper-process: not ready after ${readinessTimeoutMs} ms\n${stderrTail.join("")}`);
}

export interface OrphanCleanupDeps {
  psCommand?: (pid: number) => Promise<string | null>;
  psStartTime?: (pid: number) => Promise<string | null>;
  listeningPid?: (port: number) => Promise<number | null>;
  kill?: (pid: number, signal: NodeJS.Signals) => boolean;
  isAlive?: (pid: number) => boolean;
}

/**
 * Spec §4 "Orphan cleanup with identity, not just a PID": kill a leftover
 * child only when every identity check passes; anything uncertain is left
 * alone with the record kept for a human. Never touches a record that a
 * still-alive owner (another instance) wrote.
 */
export async function cleanupOrphanedWhisperServer(userData: string, deps: OrphanCleanupDeps = {}): Promise<"killed" | "skipped" | "none"> {
  const recordPath = whisperRecordPath(userData);
  const raw = await readFile(recordPath, "utf8").catch(() => null);
  if (raw === null) return "none";
  let record: WhisperRecord;
  try { record = JSON.parse(raw) as WhisperRecord; } catch { await rm(recordPath, { force: true }); return "none"; }
  const alive = deps.isAlive ?? isAlive;
  const command = deps.psCommand ?? psCommand;
  const startTime = deps.psStartTime ?? psStartTime;
  const owner = deps.listeningPid ?? listeningPid;
  const kill = deps.kill ?? ((pid, signal) => { try { process.kill(pid, signal); return true; } catch { return false; } });

  if (!alive(record.pid)) { await rm(recordPath, { force: true }); return "none"; }
  const ownerAlive = record.ownerPid !== process.pid && alive(record.ownerPid) && (await startTime(record.ownerPid)) === record.ownerStartTime;
  if (ownerAlive) return "skipped";
  const commandLine = await command(record.pid);
  if (!commandLine || !commandLine.startsWith(record.binaryPath)) return "skipped";
  if ((await startTime(record.pid)) !== record.childStartTime) return "skipped";
  const listener = await owner(record.port);
  if (listener !== null && listener !== record.pid) return "skipped";
  if (!kill(record.pid, "SIGTERM")) return "skipped";
  await rm(recordPath, { force: true });
  return "killed";
}
```

- [ ] **Step 5: Run** `bun run test -- whisper-process` → PASS (fake server on random ports; `lsof`/`ps` are only hit by the default deps, which the tests override).

- [ ] **Step 6: Commit** `feat(desktop): whisper-server process lifecycle with /health readiness and identity-checked orphan cleanup`.

---

### Task 9: main — `TranscriptionPort` over whisper-server's `/inference`

Spec §3.

**Files:**

- Create: `apps/desktop/src/main/transcription/whisper-server-transcription.ts`
- Test: `apps/desktop/src/main/transcription/whisper-server-transcription.test.ts`

**Interfaces:**

- Produces: `createWhisperServerTranscription(baseUrl: string, fetchImpl?: typeof fetch): TranscriptionPort`.

- [ ] **Step 1: Write the failing test**

```ts
import { createServer, type Server } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { encodeWav16 } from "@invisible-assistant/overlay-core/wav";
import { createWhisperServerTranscription } from "./whisper-server-transcription";

let server: Server; let baseUrl: string; let lastBody = ""; let nextResponse: unknown = null; let nextStatus = 200;

beforeEach(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      lastBody = Buffer.concat(chunks).toString("latin1");
      res.writeHead(nextStatus, { "content-type": "application/json" });
      res.end(typeof nextResponse === "string" ? nextResponse : JSON.stringify(nextResponse));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  nextStatus = 200;
});
afterEach(async () => { await new Promise<void>((r) => server.close(() => r())); });

const wav = encodeWav16(new Uint8Array([0, 0, 1, 0]), 16000);

describe("createWhisperServerTranscription", () => {
  it("posts multipart with file, verbose_json, temperature 0 and language=auto, and maps no_speech_prob", async () => {
    nextResponse = { text: " Hello there. ", language: "en", segments: [{ id: 0, text: " Hello there.", no_speech_prob: 0.12 }] };
    const port = createWhisperServerTranscription(baseUrl);
    const result = await port.transcribe(wav);
    expect(lastBody).toContain('name="file"; filename="segment.wav"');
    expect(lastBody).toContain('name="response_format"\r\n\r\nverbose_json');
    expect(lastBody).toContain('name="temperature"\r\n\r\n0');
    expect(lastBody).toContain('name="language"\r\n\r\nauto');
    expect(lastBody).toContain("RIFF");
    expect(result).toEqual({ text: "Hello there.", language: "en", segments: [{ text: "Hello there.", noSpeechProb: 0.12 }] });
  });

  it("tolerates a response without segments by wrapping the text as one segment without noSpeechProb", async () => {
    nextResponse = { text: "just text" };
    const result = await createWhisperServerTranscription(baseUrl).transcribe(wav);
    expect(result.segments).toEqual([{ text: "just text", noSpeechProb: undefined }]);
  });

  it("rejects on a non-200 status and on malformed JSON", async () => {
    nextStatus = 500; nextResponse = { error: "boom" };
    await expect(createWhisperServerTranscription(baseUrl).transcribe(wav)).rejects.toThrow(/500/);
    nextStatus = 200; nextResponse = "not json";
    await expect(createWhisperServerTranscription(baseUrl).transcribe(wav)).rejects.toThrow(/JSON/);
  });

  it("honours an aborted signal", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(createWhisperServerTranscription(baseUrl).transcribe(wav, controller.signal)).rejects.toThrow();
  });
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**

```ts
import type { TranscriptionPort, TranscriptionResponse } from "@invisible-assistant/overlay-core/transcription-port";

/**
 * The one concrete `TranscriptionPort` in this build (spec §3): a direct
 * multipart POST to whisper-server's `/inference`. `language=auto` is sent
 * explicitly — the server's own default is `en` (verified in v1.9.2's
 * server.cpp), so omitting it would silently transcribe everything as
 * English. `verbose_json` is what carries `no_speech_prob` (D25).
 */
export function createWhisperServerTranscription(baseUrl: string, fetchImpl: typeof fetch = fetch): TranscriptionPort {
  return {
    async transcribe(wavBytes, signal) {
      const form = new FormData();
      form.append("file", new Blob([wavBytes], { type: "audio/wav" }), "segment.wav");
      form.append("response_format", "verbose_json");
      form.append("temperature", "0");
      form.append("language", "auto");
      const response = await fetchImpl(`${baseUrl}/inference`, { method: "POST", body: form, signal });
      if (response.status !== 200) throw new Error(`whisper-server /inference returned ${response.status}`);
      let parsed: unknown;
      try { parsed = await response.json(); } catch { throw new Error("whisper-server /inference returned invalid JSON"); }
      return toResponse(parsed);
    },
  };
}

function toResponse(raw: unknown): TranscriptionResponse {
  if (typeof raw !== "object" || raw === null) throw new Error("whisper-server /inference: unexpected JSON shape");
  const record = raw as Record<string, unknown>;
  const text = typeof record["text"] === "string" ? record["text"].trim() : "";
  const language = typeof record["language"] === "string" ? record["language"] : undefined;
  const rawSegments = Array.isArray(record["segments"]) ? record["segments"] : null;
  const segments = rawSegments
    ? rawSegments.flatMap((segment) => {
        if (typeof segment !== "object" || segment === null) return [];
        const s = segment as Record<string, unknown>;
        const segmentText = typeof s["text"] === "string" ? s["text"].trim() : "";
        const prob = typeof s["no_speech_prob"] === "number" ? s["no_speech_prob"] : undefined;
        return [{ text: segmentText, noSpeechProb: prob }];
      })
    : [{ text, noSpeechProb: undefined }];
  return { text, segments, language };
}
```

- [ ] **Step 4: Run** → PASS. **Step 5: Commit** `feat(desktop): TranscriptionPort implementation over whisper-server /inference`.

---

### Task 10: main — transcription service (validation, queue, settle barrier, events)

Spec §2 "Validation on receipt", §6, §7 (settle wait), "Error handling". This is the orchestrator; it never touches Electron, so it is fully unit-tested with a controlled fake port and a fake process starter.

**Files:**

- Create: `apps/desktop/src/main/transcription/transcription-service.ts`
- Test: `apps/desktop/src/main/transcription/transcription-service.test.ts`

**Interfaces:**

- Consumes: `resolveWhisperRuntime` (Task 7), `startWhisperServer`/`cleanupOrphanedWhisperServer`/`WhisperProcessHandle` (Task 8), `createWhisperServerTranscription` (Task 9), `speechFromTranscription` + `TranscriptionPort` (Task 4), `encodeWav16` (Task 1), shared types (Task 6).
- Produces:

```ts
export interface TranscriptionServiceDeps {
  userData: string;
  modelId: string;
  getCurrentSessionId: () => string | null;
  appendAndBroadcast: (event: SessionEvent) => Promise<void>;
  onStateChanged: (state: TranscriptionEngineState) => void;
  // test seams, all optional:
  locate?: (userData: string, modelId: string) => Promise<RuntimeResolution>;
  startProcess?: (options: { binaryPath: string; modelPath: string; userData: string; engineRunId: string }) => Promise<WhisperProcessHandle>;
  cleanupOrphans?: (userData: string) => Promise<unknown>;
  createPort?: (baseUrl: string) => TranscriptionPort;
  now?: () => number;
  maxQueueDepth?: number;            // 20
  maxSegmentSeconds?: number;        // DEFAULT_VAD_CONFIG.maxSegmentSeconds
  consecutiveFailureLimit?: number;  // 3
}
export interface SettleResult { settled: boolean; pending: number; cancelled: boolean }
export class TranscriptionService {
  constructor(deps: TranscriptionServiceDeps);
  getState(): TranscriptionEngineState;
  currentRunId(): string | null;
  /** Synchronous: assigns the run id and enters `preparing`; locate/spawn/readiness continue in the background and report through `onStateChanged`. */
  start(sessionId: string): { engineRunId: string };
  /** Invalidates the run for submissions and results, aborts the in-flight request, discards the queue, reaps the child asynchronously. Resolves once the run is invalid — not once the child has exited. */
  stop(): Promise<void>;
  submit(candidate: unknown): SubmitSegmentResult;
  reportCaptureState(report: CaptureStateReport): void;
  /** Resolves when every accepted segment with sequence ≤ barrier[channel] has settled (transcribed, empty, failed or dropped), or at the deadline, or on stop()/abort. Later speech never extends the barrier. */
  waitForSettled(barrier: Record<CaptureChannel, number | null>, deadlineMs: number, signal?: AbortSignal): Promise<SettleResult>;
}
```

- [ ] **Step 1: Write the failing tests**

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import type { TranscriptionPort, TranscriptionResponse } from "@invisible-assistant/overlay-core/transcription-port";
import type { SubmittedSegment, TranscriptionEngineState } from "@shared/types";
import { TranscriptionService, type TranscriptionServiceDeps } from "./transcription-service";
import type { WhisperProcessHandle } from "./whisper-process";

/** A port whose every call is a deferred the test resolves or rejects by hand, in order. */
function controlledPort() {
  const pending: Array<{ resolve: (r: TranscriptionResponse) => void; reject: (e: Error) => void; signal?: AbortSignal }> = [];
  const port: TranscriptionPort = {
    transcribe: (_wav, signal) =>
      new Promise((resolve, reject) => {
        signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        pending.push({ resolve, reject, signal });
      }),
  };
  const text = (t: string): TranscriptionResponse => ({ text: t, language: "en", segments: [{ text: t, noSpeechProb: 0.01 }] });
  return {
    port,
    calls: () => pending.length,
    resolveNext: (t: string) => pending.shift()!.resolve(text(t)),
    resolveNextWith: (r: TranscriptionResponse) => pending.shift()!.resolve(r),
    rejectNext: () => pending.shift()!.reject(new Error("http 500")),
  };
}

function fakeHandle(): WhisperProcessHandle & { stopped: boolean } {
  const handle = { pid: 1, port: 1, baseUrl: "http://127.0.0.1:1", exited: Promise.resolve(0), stopped: false, stop: async () => { handle.stopped = true; } };
  return handle;
}

const segment = (over: Partial<SubmittedSegment> = {}): SubmittedSegment => {
  const samples = over.pcm16 ? over.pcm16.byteLength / 2 : 16000; // 1 s
  return {
    sessionId: "s1", engineRunId: "run", channel: "system", sequence: 0, startSample: 0, endSample: samples,
    startedAt: 10_000, closedAt: 10_000 + Math.round((samples / 16000) * 1000), emittedAt: 11_560,
    endReason: "silence", sampleRate: 16000, pcm16: over.pcm16 ?? new Uint8Array(samples * 2), ...over,
  };
};

let appended: SessionEvent[]; let states: TranscriptionEngineState[]; let currentSession: string | null; let handle: ReturnType<typeof fakeHandle>;

function service(over: Partial<TranscriptionServiceDeps> = {}, port?: TranscriptionPort) {
  handle = fakeHandle();
  return new TranscriptionService({
    userData: "/tmp/x", modelId: "large-v3-turbo",
    getCurrentSessionId: () => currentSession,
    appendAndBroadcast: async (e) => { appended.push(e); },
    onStateChanged: (s) => { states.push(s); },
    locate: async () => ({ ok: true, binaryPath: "/b", modelPath: "/m", modelId: "large-v3-turbo" }),
    startProcess: async () => handle,
    cleanupOrphans: async () => "none",
    createPort: () => port ?? controlledPort().port,
    ...over,
  });
}
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => { appended = []; states = []; currentSession = "s1"; });
afterEach(() => { vi.useRealTimers(); });

describe("TranscriptionService lifecycle", () => {
  it("start() assigns a run id synchronously, reports preparing then ready", async () => {
    const s = service();
    const { engineRunId } = s.start("s1");
    expect(s.getState()).toMatchObject({ status: "preparing", engineRunId });
    await flush(); await flush();
    expect(s.getState().status).toBe("ready");
    expect(states.map((x) => x.status)).toEqual(["preparing", "ready"]);
  });

  it("reports error with the setup instructions when the runtime is missing, and keeps the session usable", async () => {
    const s = service({ locate: async () => ({ ok: false, missing: [{ what: "binary", expectedPath: "/b" }], instructions: "run setup" }) });
    s.start("s1"); await flush(); await flush();
    expect(s.getState()).toMatchObject({ status: "error", detail: expect.stringContaining("run setup") });
    expect(s.submit(segment({ engineRunId: s.currentRunId()! }))).toMatchObject({ accepted: false });
  });

  it("stop() invalidates the run, aborts the in-flight request, discards the queue and reaps the child", async () => {
    const c = controlledPort(); const s = service({}, c.port);
    const run = s.start("s1").engineRunId; await flush(); await flush();
    expect(s.submit(segment({ engineRunId: run, sequence: 0 })).accepted).toBe(true);
    expect(s.submit(segment({ engineRunId: run, sequence: 1 })).accepted).toBe(true);
    await flush();
    expect(c.calls()).toBe(1);
    await s.stop();
    expect(s.getState()).toMatchObject({ status: "stopped", engineRunId: null, queueDepth: 0, inFlight: false });
    expect(handle.stopped).toBe(true);
    expect(s.submit(segment({ engineRunId: run, sequence: 2 })).accepted).toBe(false);
    expect(appended).toEqual([]);
  });
});

describe("TranscriptionService queue and events", () => {
  it("queues segments submitted while preparing and processes them FIFO once ready, with speaker/t/durationMs from the segment", async () => {
    const c = controlledPort();
    let releaseReady!: () => void;
    const s = service({ startProcess: () => new Promise((r) => { releaseReady = () => r(fakeHandle()); }) }, c.port);
    const run = s.start("s1").engineRunId;
    expect(s.submit(segment({ engineRunId: run, channel: "system", sequence: 0 })).accepted).toBe(true);
    expect(s.submit(segment({ engineRunId: run, channel: "mic", sequence: 0, startedAt: 12_000, closedAt: 13_000 })).accepted).toBe(true);
    expect(s.getState().queueDepth).toBe(2);
    releaseReady(); await flush(); await flush();
    expect(c.calls()).toBe(1);
    c.resolveNext("first"); await flush(); await flush();
    c.resolveNext("second"); await flush(); await flush();
    expect(appended).toEqual([
      { t: 10_000, kind: "speech", speaker: "them", text: "first", durationMs: 1_000 },
      { t: 12_000, kind: "speech", speaker: "me", text: "second", durationMs: 1_000 },
    ]);
    expect(s.getState()).toMatchObject({ queueDepth: 0, inFlight: false });
  });

  it("refuses invalid submissions with a reason and counts them", async () => {
    const s = service(); const run = s.start("s1").engineRunId; await flush(); await flush();
    expect(s.submit(segment({ engineRunId: "other" }))).toMatchObject({ accepted: false, reason: expect.stringContaining("run") });
    expect(s.submit(segment({ engineRunId: run, sessionId: "s9" }))).toMatchObject({ accepted: false, reason: expect.stringContaining("session") });
    expect(s.submit(segment({ engineRunId: run, pcm16: new Uint8Array(3), endSample: 1 }))).toMatchObject({ accepted: false, reason: expect.stringContaining("even") });
    expect(s.submit(segment({ engineRunId: run, endSample: 5 }))).toMatchObject({ accepted: false, reason: expect.stringContaining("sample") });
    expect(s.submit(segment({ engineRunId: run, closedAt: 12_000 }))).toMatchObject({ accepted: false, reason: expect.stringContaining("duration") });
    const tooLong = new Uint8Array((13 + 1) * 16000 * 2 + 2);
    expect(s.submit(segment({ engineRunId: run, pcm16: tooLong }))).toMatchObject({ accepted: false, reason: expect.stringContaining("long") });
    expect(s.submit(segment({ engineRunId: run, sequence: 7 })).accepted).toBe(true);
    expect(s.submit(segment({ engineRunId: run, sequence: 7 }))).toMatchObject({ accepted: false, reason: expect.stringContaining("duplicate") });
    expect(s.getState().droppedCount).toBe(6);
  });

  it("a one-second utterance closed 560 ms later passes duration validation", async () => {
    const s = service(); const run = s.start("s1").engineRunId; await flush(); await flush();
    expect(s.submit(segment({ engineRunId: run, startedAt: 10_000, closedAt: 11_000, emittedAt: 11_560 })).accepted).toBe(true);
  });

  it("drops the oldest when the bound is exceeded and explains in detail", async () => {
    const c = controlledPort(); const s = service({ maxQueueDepth: 2 }, c.port);
    const run = s.start("s1").engineRunId; await flush(); await flush();
    for (let i = 0; i < 4; i += 1) s.submit(segment({ engineRunId: run, sequence: i }));
    await flush();
    // seq 0 in flight; 1,2 queued; 3 pushed 1 out.
    expect(s.getState()).toMatchObject({ inFlight: true, queueDepth: 2, droppedCount: 1, detail: expect.stringContaining("falling behind") });
  });

  it("flags a mic turn that echoes a recent them turn", async () => {
    const c = controlledPort(); const s = service({}, c.port);
    const run = s.start("s1").engineRunId; await flush(); await flush();
    const phrase = "we can ship on friday if the security review passes";
    s.submit(segment({ engineRunId: run, channel: "system", sequence: 0, startedAt: 10_000, closedAt: 11_000 }));
    s.submit(segment({ engineRunId: run, channel: "mic", sequence: 0, startedAt: 14_000, closedAt: 15_000 }));
    await flush(); c.resolveNext(phrase); await flush(); await flush(); c.resolveNext(phrase); await flush(); await flush();
    expect(appended[1]).toMatchObject({ speaker: "me", echo: true });
  });

  it("discards a result whose session is no longer current, and counts it", async () => {
    const c = controlledPort(); const s = service({}, c.port);
    const run = s.start("s1").engineRunId; await flush(); await flush();
    s.submit(segment({ engineRunId: run })); await flush();
    currentSession = "s2";
    c.resolveNext("late words"); await flush(); await flush();
    expect(appended).toEqual([]);
    expect(s.getState().droppedCount).toBe(1);
  });

  it("a hallucination-only result appends nothing but settles", async () => {
    const c = controlledPort(); const s = service({}, c.port);
    const run = s.start("s1").engineRunId; await flush(); await flush();
    s.submit(segment({ engineRunId: run, sequence: 0 })); await flush();
    const wait = s.waitForSettled({ mic: null, system: 0 }, 1_000);
    c.resolveNextWith({ text: "[BLANK_AUDIO]", language: "en", segments: [{ text: "[BLANK_AUDIO]", noSpeechProb: 0.9 }] });
    await expect(wait).resolves.toEqual({ settled: true, pending: 0, cancelled: false });
    expect(appended).toEqual([]);
  });

  it("goes to error after three consecutive transcription failures and stops accepting", async () => {
    const c = controlledPort(); const s = service({}, c.port);
    const run = s.start("s1").engineRunId; await flush(); await flush();
    for (let i = 0; i < 3; i += 1) { s.submit(segment({ engineRunId: run, sequence: i })); await flush(); c.rejectNext(); await flush(); await flush(); }
    expect(s.getState()).toMatchObject({ status: "error", droppedCount: 3 });
    expect(handle.stopped).toBe(true);
    expect(s.submit(segment({ engineRunId: run, sequence: 9 })).accepted).toBe(false);
  });
});

describe("TranscriptionService.waitForSettled (spec §7)", () => {
  it("resolves settled once work through the barrier is done, ignoring later sequences", async () => {
    const c = controlledPort(); const s = service({}, c.port);
    const run = s.start("s1").engineRunId; await flush(); await flush();
    s.submit(segment({ engineRunId: run, sequence: 0 }));
    s.submit(segment({ engineRunId: run, sequence: 1 }));
    await flush();
    const wait = s.waitForSettled({ mic: null, system: 0 }, 1_000);
    c.resolveNext("a"); await flush(); await flush();
    await expect(wait).resolves.toEqual({ settled: true, pending: 0, cancelled: false });
    expect(s.getState().inFlight).toBe(true); // seq 1 still running, never blocked the barrier
  });

  it("times out with the pending count", async () => {
    vi.useFakeTimers();
    const c = controlledPort(); const s = service({}, c.port);
    const run = s.start("s1").engineRunId; await vi.advanceTimersByTimeAsync(1);
    s.submit(segment({ engineRunId: run, sequence: 0 })); s.submit(segment({ engineRunId: run, sequence: 1 }));
    const wait = s.waitForSettled({ mic: null, system: 1 }, 3_000);
    await vi.advanceTimersByTimeAsync(3_000);
    await expect(wait).resolves.toEqual({ settled: false, pending: 2, cancelled: false });
  });

  it("resolves cancelled on stop()", async () => {
    const c = controlledPort(); const s = service({}, c.port);
    const run = s.start("s1").engineRunId; await flush(); await flush();
    s.submit(segment({ engineRunId: run, sequence: 0 }));
    const wait = s.waitForSettled({ mic: null, system: 0 }, 10_000);
    await s.stop();
    await expect(wait).resolves.toMatchObject({ settled: false, cancelled: true });
  });

  it("resolves immediately when the barrier has no outstanding work (empty flush)", async () => {
    const s = service(); s.start("s1"); await flush(); await flush();
    await expect(s.waitForSettled({ mic: null, system: null }, 100)).resolves.toEqual({ settled: true, pending: 0, cancelled: false });
  });
});
```

- [ ] **Step 2: Run** `bun run test -- transcription-service` → FAIL (module not found).

- [ ] **Step 3: Implement** `transcription-service.ts`

```ts
import { randomBytes } from "node:crypto";
import type { EchoCandidateTurn } from "@invisible-assistant/overlay-core/echo-filter";
import { DEFAULT_ECHO_FILTER_CONFIG } from "@invisible-assistant/overlay-core/echo-filter";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { speechFromTranscription } from "@invisible-assistant/overlay-core/speech-from-transcription";
import type { TranscriptionPort } from "@invisible-assistant/overlay-core/transcription-port";
import { DEFAULT_VAD_CONFIG } from "@invisible-assistant/overlay-core/vad";
import { encodeWav16 } from "@invisible-assistant/overlay-core/wav";
import { CAPTURE_CHANNELS, SEGMENT_SAMPLE_RATE, isSegmentEndReason, type CaptureChannel, type CaptureStateReport, type SubmitSegmentResult, type SubmittedSegment, type TranscriptionEngineState } from "@shared/types";
import { resolveWhisperRuntime, type RuntimeResolution } from "./runtime-locator";
import { cleanupOrphanedWhisperServer, startWhisperServer, type WhisperProcessHandle } from "./whisper-process";
import { createWhisperServerTranscription } from "./whisper-server-transcription";

export interface TranscriptionServiceDeps {
  userData: string;
  modelId: string;
  getCurrentSessionId: () => string | null;
  appendAndBroadcast: (event: SessionEvent) => Promise<void>;
  onStateChanged: (state: TranscriptionEngineState) => void;
  locate?: (userData: string, modelId: string) => Promise<RuntimeResolution>;
  startProcess?: (options: { binaryPath: string; modelPath: string; userData: string; engineRunId: string }) => Promise<WhisperProcessHandle>;
  cleanupOrphans?: (userData: string) => Promise<unknown>;
  createPort?: (baseUrl: string) => TranscriptionPort;
  now?: () => number;
  maxQueueDepth?: number;
  maxSegmentSeconds?: number;
  consecutiveFailureLimit?: number;
}

export interface SettleResult { settled: boolean; pending: number; cancelled: boolean }

interface Run {
  id: string;
  sessionId: string;
  handle: WhisperProcessHandle | null;
  port: TranscriptionPort | null;
  queue: SubmittedSegment[];
  inFlight: { segment: SubmittedSegment; abort: AbortController } | null;
  /** Accepted, not yet settled, per channel — the settle barrier's only input. */
  outstanding: Record<CaptureChannel, Set<number>>;
  seen: Record<CaptureChannel, Set<number>>;
  recentThem: EchoCandidateTurn[];
  consecutiveFailures: number;
  invalidated: boolean;
}

interface Waiter { barrier: Record<CaptureChannel, number | null>; resolve: (r: SettleResult) => void; timer: ReturnType<typeof setTimeout>; signal?: AbortSignal; onAbort?: () => void }

const DURATION_TOLERANCE_MS = 1;

function emptyChannels<T>(make: () => T): Record<CaptureChannel, T> {
  return { mic: make(), system: make() };
}

/**
 * The live transcription orchestrator (spec §6). Owns exactly one run at a
 * time; everything session-shaped is re-validated at the two points a stale
 * result could leak — on receipt and just before append.
 */
export class TranscriptionService {
  private run: Run | null = null;
  private status: TranscriptionEngineState["status"] = "stopped";
  private detail: string | null = null;
  private droppedCount = 0;
  private speakingChannels: CaptureChannel[] = [];
  private waiters = new Set<Waiter>();
  private readonly maxQueueDepth: number;
  private readonly maxBytes: number;
  private readonly failureLimit: number;
  private readonly now: () => number;

  constructor(private readonly deps: TranscriptionServiceDeps) {
    this.maxQueueDepth = deps.maxQueueDepth ?? 20;
    const maxSeconds = deps.maxSegmentSeconds ?? DEFAULT_VAD_CONFIG.maxSegmentSeconds;
    this.maxBytes = (maxSeconds + 1) * SEGMENT_SAMPLE_RATE * 2;
    this.failureLimit = deps.consecutiveFailureLimit ?? 3;
    this.now = deps.now ?? Date.now;
  }

  getState(): TranscriptionEngineState {
    return {
      status: this.status,
      engineRunId: this.run && !this.run.invalidated ? this.run.id : null,
      modelId: this.deps.modelId,
      detail: this.detail,
      queueDepth: this.run?.queue.length ?? 0,
      inFlight: this.run?.inFlight !== null && this.run?.inFlight !== undefined,
      speakingChannels: [...this.speakingChannels],
      droppedCount: this.droppedCount,
    };
  }

  currentRunId(): string | null {
    return this.run && !this.run.invalidated ? this.run.id : null;
  }

  start(sessionId: string): { engineRunId: string } {
    if (this.run && !this.run.invalidated) throw new Error("transcription-service: a run is already active; stop it first");
    const run: Run = {
      id: randomBytes(8).toString("hex"), sessionId, handle: null, port: null, queue: [], inFlight: null,
      outstanding: emptyChannels(() => new Set<number>()), seen: emptyChannels(() => new Set<number>()),
      recentThem: [], consecutiveFailures: 0, invalidated: false,
    };
    this.run = run;
    this.droppedCount = 0;
    this.detail = null;
    this.speakingChannels = [];
    this.setStatus("preparing");
    void this.prepare(run);
    return { engineRunId: run.id };
  }

  private async prepare(run: Run): Promise<void> {
    try {
      await (this.deps.cleanupOrphans ?? cleanupOrphanedWhisperServer)(this.deps.userData);
      const resolution = await (this.deps.locate ?? resolveWhisperRuntime)(this.deps.userData, this.deps.modelId);
      if (run.invalidated) return;
      if (!resolution.ok) {
        this.fail(run, `${resolution.missing.map((m) => `${m.what} missing: ${m.expectedPath}`).join("; ")}\n${resolution.instructions}`);
        return;
      }
      const handle = await (this.deps.startProcess ?? startWhisperServer)({ binaryPath: resolution.binaryPath, modelPath: resolution.modelPath, userData: this.deps.userData, engineRunId: run.id });
      if (run.invalidated) { void handle.stop(); return; }
      run.handle = handle;
      run.port = (this.deps.createPort ?? createWhisperServerTranscription)(handle.baseUrl);
      void handle.exited.then((code) => { if (!run.invalidated && this.run === run) this.fail(run, `whisper-server exited unexpectedly with code ${code}`); });
      this.setStatus("ready");
      void this.pump(run);
    } catch (error) {
      if (!run.invalidated) this.fail(run, error instanceof Error ? error.message : String(error));
    }
  }

  private fail(run: Run, message: string): void {
    this.detail = message;
    this.setStatus("error");
    run.invalidated = true;
    run.inFlight?.abort.abort();
    for (const segment of run.queue) this.settle(run, segment, true);
    run.queue = [];
    if (run.inFlight) { this.settle(run, run.inFlight.segment, true); run.inFlight = null; }
    const handle = run.handle; run.handle = null;
    if (handle) void handle.stop();
    this.resolveWaiters(true);
    this.emit();
  }

  async stop(): Promise<void> {
    const run = this.run;
    if (!run) return;
    run.invalidated = true;
    run.inFlight?.abort.abort();
    run.queue = [];
    run.inFlight = null;
    const handle = run.handle; run.handle = null;
    this.run = null;
    this.speakingChannels = [];
    this.detail = null;
    this.setStatus("stopped");
    this.resolveWaiters(true);
    if (handle) void handle.stop(); // reaped asynchronously (spec §7 Close)
  }

  submit(candidate: unknown): SubmitSegmentResult {
    const run = this.run;
    const refuse = (reason: string): SubmitSegmentResult => { this.droppedCount += 1; this.emit(); return { accepted: false, reason }; };
    if (!run || run.invalidated || this.status === "error" || this.status === "stopped") return refuse("no active transcription run");
    const v = validateSegment(candidate, this.maxBytes);
    if (!v.ok) return refuse(v.reason);
    const segment = v.segment;
    if (segment.engineRunId !== run.id) return refuse("stale engine run");
    if (segment.sessionId !== run.sessionId || segment.sessionId !== this.deps.getCurrentSessionId()) return refuse("segment belongs to another session");
    if (run.seen[segment.channel].has(segment.sequence)) return refuse(`duplicate sequence ${segment.sequence} on ${segment.channel}`);
    run.seen[segment.channel].add(segment.sequence);
    run.outstanding[segment.channel].add(segment.sequence);
    run.queue.push(segment);
    if (run.queue.length > this.maxQueueDepth) {
      const dropped = run.queue.shift()!;
      this.settle(run, dropped, true);
      this.detail = `Transcription is falling behind; ${this.droppedCount} segment(s) dropped`;
    }
    this.emit();
    if (this.status === "ready") void this.pump(run);
    return { accepted: true };
  }

  reportCaptureState(report: CaptureStateReport): void {
    if (!this.run || report.engineRunId !== this.run.id) return;
    this.speakingChannels = [...report.speakingChannels];
    this.emit();
  }

  waitForSettled(barrier: Record<CaptureChannel, number | null>, deadlineMs: number, signal?: AbortSignal): Promise<SettleResult> {
    return new Promise((resolve) => {
      if (!this.run || this.run.invalidated) { resolve({ settled: false, pending: 0, cancelled: true }); return; }
      const pending = this.pendingFor(this.run, barrier);
      if (pending === 0) { resolve({ settled: true, pending: 0, cancelled: false }); return; }
      const waiter: Waiter = { barrier, resolve, signal, timer: setTimeout(() => { this.waiters.delete(waiter); resolve({ settled: false, pending: this.run ? this.pendingFor(this.run, barrier) : 0, cancelled: false }); }, deadlineMs) };
      if (signal) {
        waiter.onAbort = () => { clearTimeout(waiter.timer); this.waiters.delete(waiter); resolve({ settled: false, pending: this.run ? this.pendingFor(this.run, barrier) : 0, cancelled: true }); };
        signal.addEventListener("abort", waiter.onAbort, { once: true });
      }
      this.waiters.add(waiter);
    });
  }

  private pendingFor(run: Run, barrier: Record<CaptureChannel, number | null>): number {
    let count = 0;
    for (const channel of CAPTURE_CHANNELS) {
      const limit = barrier[channel];
      if (limit === null) continue;
      for (const sequence of run.outstanding[channel]) if (sequence <= limit) count += 1;
    }
    return count;
  }

  private resolveWaiters(cancelled: boolean): void {
    for (const waiter of this.waiters) {
      clearTimeout(waiter.timer);
      if (waiter.onAbort && waiter.signal) waiter.signal.removeEventListener("abort", waiter.onAbort);
      const pending = this.run && !cancelled ? this.pendingFor(this.run, waiter.barrier) : 0;
      if (cancelled) waiter.resolve({ settled: false, pending, cancelled: true });
      else if (pending === 0) waiter.resolve({ settled: true, pending: 0, cancelled: false });
      else continue;
      this.waiters.delete(waiter);
    }
  }

  private settle(run: Run, segment: SubmittedSegment, dropped: boolean): void {
    run.outstanding[segment.channel].delete(segment.sequence);
    if (dropped) this.droppedCount += 1;
    this.resolveWaiters(false);
  }

  private async pump(run: Run): Promise<void> {
    if (run.inFlight || run.invalidated || this.status !== "ready" || !run.port) return;
    const segment = run.queue.shift();
    if (!segment) { if (this.detail?.startsWith("Transcription is falling behind")) this.detail = null; this.emit(); return; }
    const abort = new AbortController();
    run.inFlight = { segment, abort };
    this.emit();
    try {
      const response = await run.port.transcribe(encodeWav16(segment.pcm16, SEGMENT_SAMPLE_RATE), abort.signal);
      if (run.invalidated) return;
      const stillCurrent = this.run === run && segment.sessionId === this.deps.getCurrentSessionId() && segment.engineRunId === run.id;
      if (!stillCurrent) { this.settle(run, segment, true); return; }
      run.consecutiveFailures = 0;
      const cutoff = segment.startedAt - DEFAULT_ECHO_FILTER_CONFIG.windowMs;
      run.recentThem = run.recentThem.filter((turn) => turn.t >= cutoff);
      const event = speechFromTranscription({ channel: segment.channel, startedAt: segment.startedAt, closedAt: segment.closedAt, response }, run.recentThem);
      if (event) {
        await this.deps.appendAndBroadcast(event);
        if (event.speaker === "them") run.recentThem.push({ t: event.t, speaker: "them", text: event.text });
      }
      this.settle(run, segment, false);
    } catch (error) {
      if (run.invalidated) return;
      run.consecutiveFailures += 1;
      this.settle(run, segment, true);
      this.detail = `Transcription failed: ${error instanceof Error ? error.message : String(error)}`;
      if (run.consecutiveFailures >= this.failureLimit) { this.fail(run, `${this.failureLimit} consecutive transcription failures — engine stopped`); return; }
    } finally {
      if (run.inFlight?.segment === segment) run.inFlight = null;
      this.emit();
    }
    void this.pump(run);
  }

  private setStatus(status: TranscriptionEngineState["status"]): void { this.status = status; this.emit(); }
  private emit(): void { this.deps.onStateChanged(this.getState()); }
}

type Validation = { ok: true; segment: SubmittedSegment } | { ok: false; reason: string };

/** Spec §2 "Validation on receipt" — trusts nothing from the renderer, even though we wrote it. */
export function validateSegment(candidate: unknown, maxBytes: number): Validation {
  if (typeof candidate !== "object" || candidate === null) return { ok: false, reason: "segment must be an object" };
  const s = candidate as Record<string, unknown>;
  const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
  const isFinite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  if (typeof s["sessionId"] !== "string" || s["sessionId"].length === 0) return { ok: false, reason: "missing session id" };
  if (typeof s["engineRunId"] !== "string" || s["engineRunId"].length === 0) return { ok: false, reason: "missing engine run id" };
  if (s["channel"] !== "mic" && s["channel"] !== "system") return { ok: false, reason: "unknown channel" };
  if (!isInt(s["sequence"]) || !isInt(s["startSample"]) || !isInt(s["endSample"])) return { ok: false, reason: "sequence and sample indices must be non-negative integers" };
  if (!isFinite(s["startedAt"]) || !isFinite(s["closedAt"]) || !isFinite(s["emittedAt"])) return { ok: false, reason: "timestamps must be finite" };
  if (s["sampleRate"] !== SEGMENT_SAMPLE_RATE) return { ok: false, reason: "sample rate must be 16000" };
  if (!isSegmentEndReason(s["endReason"])) return { ok: false, reason: "unknown end reason" };
  const pcm16 = s["pcm16"];
  if (!(pcm16 instanceof Uint8Array) || pcm16.byteLength === 0) return { ok: false, reason: "pcm16 must be a non-empty Uint8Array" };
  if (pcm16.byteLength % 2 !== 0) return { ok: false, reason: "pcm16 byte length must be even" };
  if (pcm16.byteLength > maxBytes) return { ok: false, reason: "segment too long" };
  const samples = pcm16.byteLength / 2;
  if (s["endSample"] - s["startSample"] !== samples) return { ok: false, reason: "sample range does not match pcm16 length" };
  if (s["startedAt"] > s["closedAt"]) return { ok: false, reason: "startedAt after closedAt" };
  const impliedMs = (samples / SEGMENT_SAMPLE_RATE) * 1000;
  if (Math.abs(s["closedAt"] - s["startedAt"] - impliedMs) > DURATION_TOLERANCE_MS) return { ok: false, reason: "duration does not match samples" };
  return { ok: true, segment: candidate as SubmittedSegment };
}
```

- [ ] **Step 4: Run** `bun run test -- transcription-service` → PASS. If the "times out with the pending count" case hangs under fake timers, make `prepare()`'s awaits resolve with `await vi.advanceTimersByTimeAsync(1)` twice as in the test (already written), or switch that test to real timers with `deadlineMs: 50`.

- [ ] **Step 5: Commit** `feat(desktop): transcription service with validated FIFO queue, session re-check and settle barrier`.

---

### Task 11: main — IPC surface, session hooks, replay fixtures, bootstrap wiring, single instance, coordinated quit

Spec §2 (channels), §4 ("App quit is coordinated", "Single instance"), §7 (start/close rows), file table (`transcription.ipc.ts`, `replay-fixtures.ts`, `thread.ipc.ts` `appendAndBroadcast`, `session.ipc.ts` hooks).

**Files:**

- Create: `apps/desktop/src/main/ipc/transcription.ipc.ts`, `apps/desktop/src/main/transcription/replay-fixtures.ts`
- Modify: `apps/desktop/src/main/ipc/thread.ipc.ts`, `apps/desktop/src/main/ipc/session.ipc.ts`, `apps/desktop/src/main/index.ts`
- Test: `apps/desktop/src/main/ipc/transcription.ipc.test.ts`, `apps/desktop/src/main/transcription/replay-fixtures.test.ts`, extend `thread.ipc.test.ts` and `session.ipc.test.ts`

**Interfaces:**

- Consumes: `TranscriptionService` (Task 10), `IPC_CHANNELS` (Task 6).
- Produces:

```ts
// thread.ipc.ts
export interface ThreadIpc { captureScreenshot; navigate; appendAndBroadcast(event: SessionEvent): Promise<void> }
// session.ipc.ts
export interface RegisterSessionIpcOptions { sessionsRoot; sessionManager; onStarted?: (sessionId: string) => void; onClosing?: (sessionId: string) => Promise<void> }
// transcription.ipc.ts
export interface TranscriptionIpc {
  requestFlush(request: FlushRequest): void;                         // main -> capture owner broadcast
  awaitFlushComplete(requestId: string, timeoutMs: number): Promise<FlushComplete | null>;
  broadcastState(state: TranscriptionEngineState): void;
}
export function registerTranscriptionIpc(options: { service: TranscriptionService; getReplayFixtures: () => Promise<ReplayFixture[]> }): TranscriptionIpc;
// replay-fixtures.ts
export const REPLAY_ENV = { mic: "OVERLAY_REPLAY_WAV_MIC", system: "OVERLAY_REPLAY_WAV_SYSTEM" } as const;
export async function loadReplayFixtures(env: NodeJS.ProcessEnv, readFileImpl?: typeof readFile): Promise<ReplayFixture[]>;
```

- [ ] **Step 1: Write the failing tests**

`replay-fixtures.test.ts`:

```ts
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { encodeWav } from "@invisible-assistant/overlay-core/testing";
import { loadReplayFixtures } from "./replay-fixtures";

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "replay-")); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

describe("loadReplayFixtures", () => {
  it("returns nothing when the env vars are unset", async () => {
    expect(await loadReplayFixtures({})).toEqual([]);
  });
  it("decodes a 16 kHz mono WAV per channel into pcm16", async () => {
    const path = join(dir, "sys.wav");
    await writeFile(path, encodeWav({ sampleRate: 16000, samples: new Float32Array([0, 0.5, -0.5]) }));
    const fixtures = await loadReplayFixtures({ OVERLAY_REPLAY_WAV_SYSTEM: path });
    expect(fixtures).toHaveLength(1);
    expect(fixtures[0]).toMatchObject({ channel: "system", sampleRate: 16000 });
    expect(fixtures[0]!.pcm16.byteLength).toBe(6);
  });
  it("rejects a WAV that is not 16 kHz mono", async () => {
    const path = join(dir, "bad.wav");
    await writeFile(path, encodeWav({ sampleRate: 48000, samples: new Float32Array([0]) }));
    await expect(loadReplayFixtures({ OVERLAY_REPLAY_WAV_MIC: path })).rejects.toThrow(/16 kHz mono/);
  });
});
```

`transcription.ipc.test.ts` (same `vi.mock("electron")` + `getHandlers`/`invoke` helpers as `thread.ipc.test.ts`):

```ts
describe("registerTranscriptionIpc", () => {
  it("routes submit/get-state/report to the service and broadcasts state changes", async () => {
    const submit = vi.fn(() => ({ accepted: true }));
    const service = { submit, getState: vi.fn(() => STATE), reportCaptureState: vi.fn(), waitForSettled: vi.fn(), start: vi.fn(), stop: vi.fn(), currentRunId: () => "run" } as unknown as TranscriptionService;
    const ipc = registerTranscriptionIpc({ service, getReplayFixtures: async () => [] });
    expect(await invoke(IPC_CHANNELS.transcriptionSubmitSegment, { any: "thing" })).toEqual({ accepted: true });
    expect(submit).toHaveBeenCalledWith({ any: "thing" });
    expect(await invoke(IPC_CHANNELS.transcriptionGetState)).toBe(STATE);
    await invoke(IPC_CHANNELS.transcriptionReportCaptureState, REPORT);
    expect(service.reportCaptureState).toHaveBeenCalledWith(REPORT);
    ipc.broadcastState(STATE);
    expect(sentTo).toContainEqual({ channel: IPC_CHANNELS.transcriptionStateChanged, payload: STATE });
  });

  it("requestFlush broadcasts and awaitFlushComplete resolves with the matching reply, null on timeout", async () => {
    const ipc = registerTranscriptionIpc({ service: fakeService(), getReplayFixtures: async () => [] });
    const request = { requestId: "r1", sessionId: "s1", engineRunId: "run", cutoff: null };
    const waiting = ipc.awaitFlushComplete("r1", 200);
    ipc.requestFlush(request);
    expect(sentTo).toContainEqual({ channel: IPC_CHANNELS.transcriptionFlushRequest, payload: request });
    const reply = { requestId: "r1", sessionId: "s1", engineRunId: "run", lastSequenceByChannel: { mic: 3, system: null } };
    await invoke(IPC_CHANNELS.transcriptionFlushComplete, { ...reply, requestId: "other" }); // ignored
    await invoke(IPC_CHANNELS.transcriptionFlushComplete, reply);
    await expect(waiting).resolves.toEqual(reply);
    await expect(ipc.awaitFlushComplete("never", 20)).resolves.toBeNull();
  });

  it("rejects a malformed flush-complete and serves replay fixtures", async () => {
    const fixtures = [{ channel: "mic", sampleRate: 16000, pcm16: new Uint8Array(2) }];
    registerTranscriptionIpc({ service: fakeService(), getReplayFixtures: async () => fixtures as never });
    await expect(invoke(IPC_CHANNELS.transcriptionFlushComplete, { requestId: 1 })).rejects.toThrow(/flush-complete/);
    expect(await invoke(IPC_CHANNELS.transcriptionGetReplayFixtures)).toBe(fixtures);
  });
});
```

Extend `thread.ipc.test.ts`: `appendAndBroadcast(event)` appends to the event log and sends exactly one `thread:event-appended` with that event. Extend `session.ipc.test.ts`: `onStarted` is called with the new session id after `session:start`; `onClosing` is awaited **before** `closeSession` runs (assert order with a recorded call list).

- [ ] **Step 2: Run** the three suites → FAIL.

- [ ] **Step 3: Implement**

`replay-fixtures.ts`:

```ts
import { readFile } from "node:fs/promises";
import { decodeWav } from "@invisible-assistant/overlay-core/testing";
import { floatTo16BitPcm } from "@invisible-assistant/overlay-core/audio-math";
import { CAPTURE_CHANNELS, SEGMENT_SAMPLE_RATE, type ReplayFixture } from "@shared/types";

/** Test/benchmark only (spec "Testing" e2e): when set, the renderer feeds this audio to the VAD instead of a microphone. Never set in normal use. */
export const REPLAY_ENV = { mic: "OVERLAY_REPLAY_WAV_MIC", system: "OVERLAY_REPLAY_WAV_SYSTEM" } as const;

export async function loadReplayFixtures(env: NodeJS.ProcessEnv, readFileImpl: typeof readFile = readFile): Promise<ReplayFixture[]> {
  const fixtures: ReplayFixture[] = [];
  for (const channel of CAPTURE_CHANNELS) {
    const path = env[REPLAY_ENV[channel]];
    if (!path) continue;
    const wav = decodeWav(new Uint8Array(await readFileImpl(path)));
    if (wav.sampleRate !== SEGMENT_SAMPLE_RATE) throw new Error(`replay fixture ${path} must be 16 kHz mono 16-bit PCM`);
    fixtures.push({ channel, sampleRate: SEGMENT_SAMPLE_RATE, pcm16: floatTo16BitPcm(wav.samples) });
  }
  return fixtures;
}
```

(`decodeWav` already rejects non-mono; if it does not, add the check the same way.)

`transcription.ipc.ts`:

```ts
import { BrowserWindow, ipcMain } from "electron";
import { IPC_CHANNELS, type FlushComplete, type FlushRequest, type ReplayFixture, type TranscriptionEngineState } from "@shared/types";
import type { TranscriptionService } from "../transcription/transcription-service";

export interface TranscriptionIpc {
  requestFlush(request: FlushRequest): void;
  awaitFlushComplete(requestId: string, timeoutMs: number): Promise<FlushComplete | null>;
  broadcastState(state: TranscriptionEngineState): void;
}

function isFlushComplete(value: unknown): value is FlushComplete {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  const seq = v["lastSequenceByChannel"] as Record<string, unknown> | undefined;
  return typeof v["requestId"] === "string" && typeof v["sessionId"] === "string" && typeof v["engineRunId"] === "string" &&
    typeof seq === "object" && seq !== null && ["mic", "system"].every((c) => seq[c] === null || (typeof seq[c] === "number" && Number.isInteger(seq[c])));
}

function isCaptureStateReport(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v["sessionId"] === "string" && typeof v["engineRunId"] === "string" && Array.isArray(v["speakingChannels"]);
}

/** Spec §2's channel table. One window owns capture in this build; "capture owner" is every window today, filtered by run id on the renderer side. */
export function registerTranscriptionIpc(options: { service: TranscriptionService; getReplayFixtures: () => Promise<ReplayFixture[]> }): TranscriptionIpc {
  const { service } = options;
  const flushWaiters = new Map<string, (reply: FlushComplete) => void>();
  const broadcast = (channel: string, payload: unknown): void => {
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send(channel, payload);
  };

  ipcMain.handle(IPC_CHANNELS.transcriptionSubmitSegment, (_event, segment: unknown) => service.submit(segment));
  ipcMain.handle(IPC_CHANNELS.transcriptionGetState, () => service.getState());
  ipcMain.handle(IPC_CHANNELS.transcriptionReportCaptureState, (_event, report: unknown) => {
    if (!isCaptureStateReport(report)) throw new Error("transcription:report-capture-state expects a CaptureStateReport");
    service.reportCaptureState(report as never);
  });
  ipcMain.handle(IPC_CHANNELS.transcriptionFlushComplete, (_event, reply: unknown) => {
    if (!isFlushComplete(reply)) throw new Error("transcription:flush-complete expects a FlushComplete");
    flushWaiters.get(reply.requestId)?.(reply);
  });
  ipcMain.handle(IPC_CHANNELS.transcriptionGetReplayFixtures, () => options.getReplayFixtures());

  return {
    requestFlush: (request) => broadcast(IPC_CHANNELS.transcriptionFlushRequest, request),
    awaitFlushComplete: (requestId, timeoutMs) =>
      new Promise((resolve) => {
        const timer = setTimeout(() => { flushWaiters.delete(requestId); resolve(null); }, timeoutMs);
        flushWaiters.set(requestId, (reply) => { clearTimeout(timer); flushWaiters.delete(requestId); resolve(reply); });
      }),
    broadcastState: (state) => broadcast(IPC_CHANNELS.transcriptionStateChanged, state),
  };
}
```

`thread.ipc.ts` — extract the append+broadcast pair used by `captureAndAppend` into a function and return it:

```ts
  const appendAndBroadcast = async (event: SessionEvent): Promise<void> => {
    await options.eventLog.append(event);
    broadcastEvent(event);
  };
  // in captureAndAppend: replace `await options.eventLog.append(event); broadcastEvent(event);` with `await appendAndBroadcast(event);`
  return { captureScreenshot: captureAndAppend, navigate: broadcastNavigate, appendAndBroadcast };
```

`session.ipc.ts` — add the two hooks:

```ts
export interface RegisterSessionIpcOptions {
  sessionsRoot: string;
  sessionManager: SessionManager;
  /** Fired after the session folder exists — bootstrap() starts the transcription engine here. */
  onStarted?: (sessionId: string) => void;
  /** Awaited before the durable close — bootstrap() invalidates the transcription run here. Must be fast (spec §7). */
  onClosing?: (sessionId: string) => Promise<void>;
}
// sessionStart handler:
    async (_event, rawProfileSlug: unknown): Promise<{ sessionId: string }> => {
      /* validation unchanged */
      const result = await sessionManager.startSession(rawProfileSlug);
      options.onStarted?.(result.sessionId);
      return result;
    },
// sessionClose handler:
    async (): Promise<{ sessionId: string } | null> => {
      const current = sessionManager.getCurrentSessionId();
      if (current) await options.onClosing?.(current);
      return sessionManager.closeSession();
    },
```

`src/main/index.ts` — three changes, in this order:

1. **Single instance**, at module level right after the `disableFeatures` block:

```ts
// Spec §4 "Single instance": one capture owner, one runtime child. A second
// launch exits immediately; the first brings its window forward without
// touching the session.
if (!app.requestSingleInstanceLock()) {
  app.exit(0);
} else {
  app.on("second-instance", () => {
    const window = BrowserWindow.getAllWindows()[0];
    if (window) window.showInactive();
  });
}
```

Playwright's e2e each launch with their own `--user-data-dir`, so the lock (keyed on userData) never collides across suites; keep `workers: 1` as is.

2. **Wiring inside `bootstrap()`**, after `registerThreadIpc(...)` and before `registerAskIpc(...)`:

```ts
  const transcriptionService = new TranscriptionService({
    userData,
    modelId: DEFAULT_WHISPER_MODEL_ID,
    getCurrentSessionId: () => sessionManager.getCurrentSessionId(),
    appendAndBroadcast: (event) => threadIpc.appendAndBroadcast(event),
    onStateChanged: (state) => transcriptionIpc.broadcastState(state),
  });
  const transcriptionIpc = registerTranscriptionIpc({
    service: transcriptionService,
    getReplayFixtures: () => loadReplayFixtures(process.env),
  });
```

and change the earlier `registerSessionIpc({ sessionsRoot, sessionManager })` call to:

```ts
  registerSessionIpc({
    sessionsRoot,
    sessionManager,
    onStarted: (sessionId) => { transcriptionService.start(sessionId); },
    onClosing: () => transcriptionService.stop(),
  });
```

(`registerSessionIpc` must therefore move below the service construction, or the service must be constructed before it — move the `registerSessionIpc` call down; `SessionManager` construction stays where it is.) `TranscriptionService.onStateChanged` referencing `transcriptionIpc` before its declaration is safe because it is only invoked later, after `start()`.

3. **Coordinated quit**, replacing `app.on("will-quit", () => shortcuts.unregisterAll());`:

```ts
  let quitCoordinated = false;
  app.on("will-quit", (event) => {
    shortcuts.unregisterAll();
    if (quitCoordinated) return;
    event.preventDefault();
    quitCoordinated = true;
    void transcriptionService.stop().finally(() => app.quit());
  });
```

`stop()` resolves once the run is invalid and the child's `stop()` has been _started_; to actually await the child's exit within the 3 s grace, make `TranscriptionService.stop()` return after `handle.stop()` when called with `{ awaitChild: true }` — add that optional parameter in Task 10's `stop(options?: { awaitChild?: boolean })` and use it here: `transcriptionService.stop({ awaitChild: true })`.

- [ ] **Step 4: Run** `cd apps/desktop && bun run check-types && bun run test` → PASS. Then `bun run build && ./node_modules/.bin/electron out/main/index.js`: start a session in the Overlay tab with no runtime installed → the app keeps running, `transcription:get-state` (DevTools: `await window.api.transcription.getState()`) reads `status: "error"` with the setup instructions in `detail`. Launch a second instance while the first runs → it exits at once.

- [ ] **Step 5: Commit** `feat(desktop): transcription IPC, session hooks, single-instance lock and coordinated quit`.

---

### Task 12: main — Ask cutoff protocol (flush, bounded settle wait, context-incomplete decision)

Spec §7 "Ask" row, "Ask cutoff and completeness", "Review refinements" 1, "Additional acceptance cases". Ask never waits on a queue that keeps filling: it waits for a fixed barrier, at most 3 s (provisional), then asks the person.

**Files:**

- Modify: `apps/desktop/src/main/ai/ask-session.ts`, `apps/desktop/src/main/ipc/ask.ipc.ts`, `apps/desktop/src/main/index.ts` (pass the new deps)
- Test: `apps/desktop/src/main/ai/ask-session.test.ts`, `apps/desktop/src/main/ipc/ask.ipc.test.ts`

**Interfaces:**

- Consumes: `TranscriptionIpc.requestFlush/awaitFlushComplete` (Task 11), `TranscriptionService.waitForSettled/currentRunId` (Task 10), `AskRequest.captureCutoff`, `AskStreamEvent` `context-incomplete`/`cancelled`, `AskPendingDecision` (Task 6).
- Produces:

```ts
// ask-session.ts
export const ASK_PREPARATION_LIMIT_MS = 3_000; // provisional — spec §7; the benchmark tunes it
export interface AskContextPreparation {
  /** Runs the flush protocol and waits for the barrier; resolves with what is still pending. */
  prepare(cutoff: CaptureCutoff | null, signal: AbortSignal): Promise<{ pending: number; reason: string | null }>;
  /** Blocks until the renderer answers a `context-incomplete` event for this ask. */
  awaitDecision(askId: string, signal: AbortSignal): Promise<AskPendingDecision>;
}
export interface AskSessionDeps { /* existing */ prepareContext?: AskContextPreparation }
export async function* runAsk(request: AskRequest, deps: AskSessionDeps, askId: string, signal: AbortSignal): AsyncGenerator<AskStreamEvent>;
// ask.ipc.ts
export interface RegisterAskIpcOptions { askSessionDeps: AskSessionDeps; transcription?: { ipc: TranscriptionIpc; service: TranscriptionService; getCurrentSessionId: () => string | null } }
```

- [ ] **Step 1: Write the failing tests**

Append to `ask-session.test.ts` (follow the file's existing fake provider that records the `ProviderRequest`):

```ts
describe("runAsk with a capture cutoff (spec §7)", () => {
  const cutoff = { atEpochMs: 10_000, lastFrameIndexByChannel: { mic: 40, system: 40 } };

  it("prepares context before reading events and excludes events after the cutoff", async () => {
    const order: string[] = [];
    const events: SessionEvent[] = [
      { t: 9_000, kind: "speech", speaker: "them", text: "before", durationMs: 500 },
      { t: 10_500, kind: "speech", speaker: "them", text: "after", durationMs: 500 },
      { t: 9_900, kind: "screen", imageRef: "screenshots/a.png" },
    ];
    const deps = fakeDeps({ events, onReadAll: () => order.push("read") });
    deps.prepareContext = { prepare: async () => { order.push("prepare"); return { pending: 0, reason: null }; }, awaitDecision: async () => "proceed" };
    const seen = await collect(runAsk({ profileSlug: "interview", question: "q", captureCutoff: cutoff }, deps, "a1", new AbortController().signal));
    expect(order).toEqual(["prepare", "read"]);
    const transcript = seen.providerRequest.messages[0]!.content[0]!.text;
    expect(transcript).toContain("them: before");
    expect(transcript).not.toContain("after");
  });

  it("yields context-incomplete and honours 'proceed' with a visible reason, never appending pending text", async () => {
    const deps = fakeDeps({ events: [] });
    deps.prepareContext = { prepare: async () => ({ pending: 2, reason: "2 segments still transcribing" }), awaitDecision: async () => "proceed" };
    const seen = await collect(runAsk({ profileSlug: "interview", question: "q", captureCutoff: cutoff }, deps, "a1", new AbortController().signal));
    expect(seen.events[0]).toEqual({ type: "context-incomplete", pendingSegments: 2, reason: "2 segments still transcribing" });
    expect(seen.events.at(-1)?.type).toBe("done");
  });

  it("'wait' re-runs preparation with the same cutoff; 'cancel' yields cancelled and writes nothing", async () => {
    const prepare = vi.fn().mockResolvedValueOnce({ pending: 1, reason: "1 pending" }).mockResolvedValueOnce({ pending: 0, reason: null });
    const deps = fakeDeps({ events: [] });
    deps.prepareContext = { prepare, awaitDecision: async () => "wait" };
    await collect(runAsk({ profileSlug: "interview", question: "q", captureCutoff: cutoff }, deps, "a1", new AbortController().signal));
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(prepare.mock.calls[1]![0]).toBe(cutoff);

    const cancelDeps = fakeDeps({ events: [] });
    cancelDeps.prepareContext = { prepare: async () => ({ pending: 1, reason: "1 pending" }), awaitDecision: async () => "cancel" };
    const seen = await collect(runAsk({ profileSlug: "interview", question: "q", captureCutoff: cutoff }, cancelDeps, "a1", new AbortController().signal));
    expect(seen.events.map((e) => e.type)).toEqual(["context-incomplete", "cancelled"]);
    expect(cancelDeps.appended).toEqual([]);
  });

  it("without a cutoff, skips preparation entirely (no capture owner)", async () => {
    const prepare = vi.fn();
    const deps = fakeDeps({ events: [] });
    deps.prepareContext = { prepare, awaitDecision: async () => "proceed" };
    await collect(runAsk({ profileSlug: "interview", question: "q" }, deps, "a1", new AbortController().signal));
    expect(prepare).not.toHaveBeenCalled();
  });
});
```

Append to `ask.ipc.test.ts`:

```ts
describe("ask.ipc flush protocol", () => {
  it("broadcasts a flush request carrying the renderer's cutoff, waits for the matching reply, then waits for the barrier", async () => {
    const calls: string[] = [];
    const ipc = { requestFlush: vi.fn(() => calls.push("flush")), awaitFlushComplete: vi.fn(async () => { calls.push("reply"); return { requestId: "x", sessionId: "s1", engineRunId: "run", lastSequenceByChannel: { mic: 2, system: null } }; }), broadcastState: vi.fn() };
    const service = { waitForSettled: vi.fn(async (barrier) => { calls.push(`settle:${JSON.stringify(barrier)}`); return { settled: true, pending: 0, cancelled: false }; }), currentRunId: () => "run" };
    registerAskIpc({ askSessionDeps: depsWithScriptedProvider(), transcription: { ipc: ipc as never, service: service as never, getCurrentSessionId: () => "s1" } });
    await invoke(IPC_CHANNELS.askAsk, { profileSlug: "interview", question: "q", captureCutoff: { atEpochMs: 1, lastFrameIndexByChannel: { mic: 5, system: null } } });
    await new Promise((r) => setTimeout(r, 10));
    expect(calls).toEqual(["flush", "reply", 'settle:{"mic":2,"system":null}']);
    expect(vi.mocked(ipc.requestFlush).mock.calls[0]![0]).toMatchObject({ sessionId: "s1", engineRunId: "run", cutoff: { atEpochMs: 1 } });
  });

  it("ask:resolve-pending routes the decision to the waiting ask and rejects unknown decisions", async () => {
    registerAskIpc({ askSessionDeps: depsWithScriptedProvider() });
    await expect(invoke(IPC_CHANNELS.askResolvePending, { askId: "a", decision: "later" })).rejects.toThrow(/decision/);
  });
});
```

- [ ] **Step 2: Run** → FAIL (signature changes).

- [ ] **Step 3: Implement**

`ask-session.ts` — new exports and the preparation loop at the top of `runAsk`, before profile reading:

```ts
export const ASK_PREPARATION_LIMIT_MS = 3_000;

export interface AskContextPreparation {
  prepare(cutoff: CaptureCutoff | null, signal: AbortSignal): Promise<{ pending: number; reason: string | null }>;
  awaitDecision(askId: string, signal: AbortSignal): Promise<AskPendingDecision>;
}

export interface AskSessionDeps {
  profilesRoot: string;
  eventLog: AskSessionEventLog;
  resolveProvider: (profile: AskProfileForProvider) => Promise<ReasoningSessionResult>;
  readScreenshotAsDataUrl: (imageRef: string) => Promise<string | null>;
  /** Absent in tests that do not exercise the cutoff; absent at runtime only if no transcription subsystem is wired. */
  prepareContext?: AskContextPreparation;
}

function buildTranscript(events: SessionEvent[], cutoffEpochMs: number | null): string {
  const lines = [...events]
    .sort((a, b) => a.t - b.t)
    .filter((event) => cutoffEpochMs === null || event.t <= cutoffEpochMs)
    .filter(isSpeechEvent)
    .filter((event) => !event.echo)
    .map((event) => `${event.speaker}: ${event.text}`);
  return lines.length > 0 ? lines.join("\n") : "(nothing captured yet in this session)";
}

export async function* runAsk(request: AskRequest, deps: AskSessionDeps, askId: string, signal: AbortSignal): AsyncGenerator<AskStreamEvent, void, unknown> {
  const cutoff = request.captureCutoff ?? null;
  if (cutoff && deps.prepareContext) {
    // Spec §7: a fixed barrier, a bounded wait, then the person decides. Later
    // speech never extends the barrier; a renewed wait keeps the same cutoff.
    for (;;) {
      if (signal.aborted) { yield { type: "cancelled" }; return; }
      const outcome = await deps.prepareContext.prepare(cutoff, signal);
      if (outcome.pending === 0) break;
      yield { type: "context-incomplete", pendingSegments: outcome.pending, reason: outcome.reason ?? "Recent speech is still processing" };
      const decision = await deps.prepareContext.awaitDecision(askId, signal);
      if (decision === "cancel" || signal.aborted) { yield { type: "cancelled" }; return; }
      if (decision === "proceed") break;
    }
  }
  // ...existing body unchanged, except:
  //   transcript: buildTranscript(events, cutoff?.atEpochMs ?? null),
  //   and the final append only if `!signal.aborted`.
}
```

`ask.ipc.ts` — the protocol lives here because it needs both IPC objects:

```ts
export interface RegisterAskIpcOptions {
  askSessionDeps: AskSessionDeps;
  transcription?: { ipc: TranscriptionIpc; service: TranscriptionService; getCurrentSessionId: () => string | null };
}

const VALID_DECISIONS = new Set<AskPendingDecision>(["wait", "proceed", "cancel"]);

export function registerAskIpc(options: RegisterAskIpcOptions): void {
  const decisions = new Map<string, (decision: AskPendingDecision) => void>();
  const controllers = new Map<string, AbortController>();

  const prepareContext: AskContextPreparation | undefined = options.transcription && {
    prepare: async (cutoff, signal) => {
      const { ipc, service, getCurrentSessionId } = options.transcription!;
      const sessionId = getCurrentSessionId();
      const engineRunId = service.currentRunId();
      if (!sessionId || !engineRunId) return { pending: 0, reason: null };
      const startedAt = Date.now();
      const requestId = randomBytes(8).toString("hex");
      ipc.requestFlush({ requestId, sessionId, engineRunId, cutoff });
      const reply = await ipc.awaitFlushComplete(requestId, ASK_PREPARATION_LIMIT_MS);
      if (!reply) return { pending: 1, reason: "The capture owner did not confirm the flush in time" };
      const remaining = Math.max(0, ASK_PREPARATION_LIMIT_MS - (Date.now() - startedAt));
      const result = await service.waitForSettled(reply.lastSequenceByChannel, remaining, signal);
      if (result.cancelled) return { pending: result.pending, reason: "The session closed while preparing" };
      return { pending: result.pending, reason: result.pending > 0 ? `${result.pending} segment(s) of recent speech still transcribing` : null };
    },
    awaitDecision: (askId, signal) =>
      new Promise((resolve) => {
        const onAbort = () => { decisions.delete(askId); resolve("cancel"); };
        signal.addEventListener("abort", onAbort, { once: true });
        decisions.set(askId, (decision) => { signal.removeEventListener("abort", onAbort); decisions.delete(askId); resolve(decision); });
      }),
  };

  const runAndBroadcast = async (askId: string, request: AskRequest): Promise<void> => {
    const controller = new AbortController();
    controllers.set(askId, controller);
    try {
      for await (const event of runAsk(request, { ...options.askSessionDeps, prepareContext }, askId, controller.signal)) broadcastChunk(askId, event);
    } catch (error) {
      const message = error instanceof Error ? error.message : "An unknown error occurred.";
      broadcastChunk(askId, { type: "error", message });
    } finally {
      controllers.delete(askId);
      decisions.delete(askId);
    }
  };

  ipcMain.handle(IPC_CHANNELS.askAsk, (_event, request: unknown) => { /* unchanged validation + captureCutoff shape check */ });

  ipcMain.handle(IPC_CHANNELS.askResolvePending, (_event, payload: unknown) => {
    const p = payload as { askId?: unknown; decision?: unknown };
    if (typeof p?.askId !== "string" || !VALID_DECISIONS.has(p.decision as AskPendingDecision)) throw new Error("ask:resolve-pending expects { askId: string, decision: 'wait' | 'proceed' | 'cancel' }");
    decisions.get(p.askId)?.(p.decision as AskPendingDecision);
  });
}
```

Extend `isValidAskRequest` to accept `captureCutoff` as `null`/absent or `{ atEpochMs: finite number, lastFrameIndexByChannel: { mic: int|null, system: int|null } }`. Session close must abort in-flight asks: export `abortAllAsks()` from the returned object (`registerAskIpc` now returns `{ abortAll(): void }` that aborts every controller) and call it from `bootstrap()`'s `onClosing` before `transcriptionService.stop()`.

In `bootstrap()`: `registerAskIpc({ askSessionDeps: {...}, transcription: { ipc: transcriptionIpc, service: transcriptionService, getCurrentSessionId: () => sessionManager.getCurrentSessionId() } })`.

- [ ] **Step 4: Run** `bun run test` in `apps/desktop` → PASS. **Step 5: Commit** `feat(desktop): Ask freezes a capture cutoff, flushes, waits a bounded time and asks before answering incomplete`.

---

### Task 13: renderer — PCM tap worklet

Spec §1 "PCM tap worklet". A worklet cannot import from the renderer's React code; it may import pure helpers because Vite bundles it.

**Files:**

- Create: `apps/desktop/src/renderer/src/features/capture/pcm-tap.worklet.ts`
- Test: `apps/desktop/src/renderer/src/features/capture/pcm-tap.test.ts` (tests the framing logic, exported separately from the `registerProcessor` call)

**Interfaces:**

- Produces: `createFrameAccumulator(frameSize: number, post: (frame: Float32Array) => void): { push(inputChannels: readonly Float32Array[]): void }` (pure, testable); the worklet registers `"pcm-tap"` and posts 320-sample mono `Float32Array` frames with the buffer transferred.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import { createFrameAccumulator } from "./pcm-tap.worklet";

describe("createFrameAccumulator", () => {
  it("accumulates 128-sample quanta into 320-sample frames and downmixes stereo", () => {
    const frames: Float32Array[] = [];
    const acc = createFrameAccumulator(320, (f) => frames.push(f));
    const left = new Float32Array(128).fill(1);
    const right = new Float32Array(128).fill(0);
    for (let i = 0; i < 5; i += 1) acc.push([left, right]); // 640 samples
    expect(frames).toHaveLength(2);
    expect(frames[0]!.length).toBe(320);
    expect(frames[0]![0]).toBe(0.5);
  });
  it("ignores an empty input (no channels) without posting", () => {
    const frames: Float32Array[] = [];
    createFrameAccumulator(320, (f) => frames.push(f)).push([]);
    expect(frames).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run** `cd apps/desktop && bun run test -- pcm-tap` → FAIL.

- [ ] **Step 3: Implement**

```ts
import { downmixToMono } from "@invisible-assistant/overlay-core/audio-math";

/**
 * Turns Web Audio's 128-sample render quanta into fixed 320-sample mono
 * frames (20 ms at 16 kHz — `DEFAULT_VAD_CONFIG.frameDurationMs`). Exported
 * for unit tests; the worklet below is the only production caller.
 */
export function createFrameAccumulator(frameSize: number, post: (frame: Float32Array) => void) {
  let buffer = new Float32Array(frameSize);
  let filled = 0;
  return {
    push(inputChannels: readonly Float32Array[]): void {
      if (inputChannels.length === 0) return;
      const mono = downmixToMono(inputChannels);
      let offset = 0;
      while (offset < mono.length) {
        const take = Math.min(frameSize - filled, mono.length - offset);
        buffer.set(mono.subarray(offset, offset + take), filled);
        filled += take;
        offset += take;
        if (filled === frameSize) {
          post(buffer);
          buffer = new Float32Array(frameSize);
          filled = 0;
        }
      }
    },
  };
}

declare const AudioWorkletProcessor: { new (): { port: MessagePort } };
declare function registerProcessor(name: string, processor: unknown): void;

if (typeof registerProcessor === "function") {
  class PcmTapProcessor extends AudioWorkletProcessor {
    private readonly accumulator = createFrameAccumulator(320, (frame) => this.port.postMessage(frame, [frame.buffer]));
    process(inputs: Float32Array[][]): boolean {
      const input = inputs[0];
      if (input) this.accumulator.push(input);
      return true;
    }
  }
  registerProcessor("pcm-tap", PcmTapProcessor);
}
```

The `typeof registerProcessor` guard is what lets vitest import the module for the accumulator test outside an `AudioWorkletGlobalScope`.

- [ ] **Step 4: Run** → PASS. **Step 5: Commit** `feat(desktop): pcm-tap AudioWorklet producing 20 ms mono frames`.

---

### Task 14: renderer — capture engine singleton, VAD wiring, submit, flush/cutoff, replay

Spec §1, §7 (cutoff at activation), §9 (engine leaves React), "Testing" (renderer).

**Files:**

- Create: `apps/desktop/src/renderer/src/features/capture/capture-engine.ts`
- Rewrite: `apps/desktop/src/renderer/src/features/capture/use-capture.ts` (thin binding, same return shape plus nothing else)
- Test: `apps/desktop/src/renderer/src/features/capture/capture-engine.test.ts`; existing `capture-panel.test.tsx` keeps passing with two added stubs (see Step 4)

**Interfaces:**

- Consumes: `createVadChannel` + `flush`/`lastFrameIndex` (Task 3), `floatTo16BitPcm` (Task 1), `window.api.transcription.*` (Task 6), `acquireMicStream`/`acquireSystemAudioStream`, `computeCaptureChannelState`/`describeAcquisitionError`/`isPermissionRefusal`, `computeMeterLevel` (all existing).
- Produces:

```ts
export interface CaptureSession { sessionId: string; engineRunId: string }
export interface CaptureEngineSnapshot {
  captureState: CaptureState; micLevel: number; systemLevel: number;
  isRunning: boolean; isStarting: boolean; errors: CaptureErrors;
  speakingChannels: CaptureChannel[];
  session: CaptureSession | null;
}
export interface StartCaptureOptions { audioMode: AudioMode; captureDisplayId: string | null; session: CaptureSession | null }
export interface CaptureEngine {
  getSnapshot(): CaptureEngineSnapshot;
  subscribe(listener: () => void): () => void;
  start(options: StartCaptureOptions): Promise<void>;
  stop(): void;
  /** Frozen at Ask activation: last received frame index per channel + wall clock. */
  markCutoff(): CaptureCutoff;
  /** Closes open audio through the cutoff on each channel and submits it; resolves with the last submitted sequence per channel after the submissions were acknowledged. */
  flush(cutoff: CaptureCutoff | null): Promise<Record<CaptureChannel, number | null>>;
  refreshPermissions(): Promise<void>;
}
export function createCaptureEngine(deps?: Partial<CaptureEngineDeps>): CaptureEngine;   // test seam
export const captureEngine: CaptureEngine;                                                  // the module singleton
```

with `CaptureEngineDeps = { api: DesktopApi; createAudioContext: () => AudioContext; loadWorklet: (ctx: AudioContext) => Promise<void>; createTap: (ctx: AudioContext, stream: MediaStream, onFrame: (f: Float32Array) => void) => { disconnect(): void }; acquireMic; acquireSystem; now: () => number; meterIntervalMs: number }`.

- [ ] **Step 1: Write the failing tests** `capture-engine.test.ts`

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_VAD_CONFIG } from "@invisible-assistant/overlay-core/vad";
import { installFakeApi } from "@renderer/test/fake-api";
import { createCaptureEngine, type CaptureEngine } from "./capture-engine";

vi.mock("./pcm-tap.worklet?worker&url", () => ({ default: "worklet.js" }));

const loud = new Float32Array(320).fill(DEFAULT_VAD_CONFIG.onsetRmsThreshold * 2);
const quiet = new Float32Array(320).fill(0);

function harness() {
  const state = installFakeApi({ currentSession: { sessionId: "s1", profileSlug: "interview" } });
  const taps: Record<string, (frame: Float32Array) => void> = {};
  let tapCount = 0;
  const engine = createCaptureEngine({
    api: window.api,
    createAudioContext: () => ({ sampleRate: 16000, close: async () => {}, createAnalyser: () => ({ fftSize: 1024, getFloatTimeDomainData: (a: Float32Array) => a.fill(0.2), disconnect: () => {} }), createMediaStreamSource: () => ({ connect: () => {} }) }) as unknown as AudioContext,
    loadWorklet: async () => {},
    createTap: (_ctx, _stream, onFrame) => { taps[tapCount === 0 ? "mic" : "system"] = onFrame; tapCount += 1; return { disconnect: () => {} }; },
    acquireMic: async () => ({ getTracks: () => [], getAudioTracks: () => [], getVideoTracks: () => [], removeTrack: () => {} }) as unknown as MediaStream,
    acquireSystem: async () => ({ getTracks: () => [], getAudioTracks: () => [], getVideoTracks: () => [], removeTrack: () => {} }) as unknown as MediaStream,
    now: () => 100_000,
    meterIntervalMs: 100,
  });
  return { state, engine, taps };
}
const flushMicrotasks = () => new Promise((r) => setTimeout(r, 0));

describe("captureEngine", () => {
  let engine: CaptureEngine;
  afterEach(() => engine?.stop());

  it("feeds frames through the VAD and submits a closed segment with channel, sequence, samples and audio times", async () => {
    const h = harness(); engine = h.engine;
    await engine.start({ audioMode: "both", captureDisplayId: null, session: { sessionId: "s1", engineRunId: "run" } });
    for (let i = 0; i < 50; i += 1) h.taps["system"]!(loud);           // 1 s of voice
    for (let i = 0; i < DEFAULT_VAD_CONFIG.silenceFramesToEndSegment + 1; i += 1) h.taps["system"]!(quiet);
    await flushMicrotasks();
    expect(h.state.submittedSegments).toHaveLength(1);
    const s = h.state.submittedSegments[0]!;
    expect(s).toMatchObject({ sessionId: "s1", engineRunId: "run", channel: "system", sequence: 0, endReason: "silence", sampleRate: 16000 });
    expect(s.endSample - s.startSample).toBe(s.pcm16.byteLength / 2);
    expect(s.closedAt - s.startedAt).toBeCloseTo(((s.endSample - s.startSample) / 16000) * 1000, 0);
    expect(s.emittedAt).toBeGreaterThanOrEqual(s.closedAt);
  });

  it("reports speaking channels while a segment is open and clears them when it closes", async () => {
    const h = harness(); engine = h.engine;
    await engine.start({ audioMode: "both", captureDisplayId: null, session: { sessionId: "s1", engineRunId: "run" } });
    for (let i = 0; i < 5; i += 1) h.taps["mic"]!(loud);
    await flushMicrotasks();
    expect(engine.getSnapshot().speakingChannels).toEqual(["mic"]);
    expect(h.state.captureStateReports.at(-1)?.speakingChannels).toEqual(["mic"]);
    for (let i = 0; i < DEFAULT_VAD_CONFIG.silenceFramesToEndSegment + 1; i += 1) h.taps["mic"]!(quiet);
    await flushMicrotasks();
    expect(engine.getSnapshot().speakingChannels).toEqual([]);
  });

  it("markCutoff freezes the last received frame index; flush submits through it and keeps later audio open", async () => {
    const h = harness(); engine = h.engine;
    await engine.start({ audioMode: "both", captureDisplayId: null, session: { sessionId: "s1", engineRunId: "run" } });
    for (let i = 0; i < 10; i += 1) h.taps["mic"]!(loud);
    const cutoff = engine.markCutoff();
    expect(cutoff.lastFrameIndexByChannel).toEqual({ mic: 9, system: -1 });
    for (let i = 0; i < 5; i += 1) h.taps["mic"]!(loud);                 // after the cutoff
    const last = await engine.flush(cutoff);
    expect(last).toEqual({ mic: 0, system: null });
    const flushed = h.state.submittedSegments[0]!;
    expect(flushed.endReason).toBe("flush");
    expect(flushed.endSample).toBe(10 * 320);
    expect(engine.getSnapshot().speakingChannels).toEqual(["mic"]);       // remainder still open
  });

  it("flush with nothing open resolves with nulls and submits nothing", async () => {
    const h = harness(); engine = h.engine;
    await engine.start({ audioMode: "both", captureDisplayId: null, session: { sessionId: "s1", engineRunId: "run" } });
    await expect(engine.flush(engine.markCutoff())).resolves.toEqual({ mic: null, system: null });
    expect(h.state.submittedSegments).toHaveLength(0);
  });

  it("without a session, frames are metered but never submitted", async () => {
    const h = harness(); engine = h.engine;
    await engine.start({ audioMode: "both", captureDisplayId: null, session: null });
    for (let i = 0; i < 50; i += 1) h.taps["mic"]!(loud);
    for (let i = 0; i < 40; i += 1) h.taps["mic"]!(quiet);
    await flushMicrotasks();
    expect(h.state.submittedSegments).toHaveLength(0);
  });

  it("answers a flush request from main for its own run and ignores another run's", async () => {
    const h = harness(); engine = h.engine;
    await engine.start({ audioMode: "both", captureDisplayId: null, session: { sessionId: "s1", engineRunId: "run" } });
    h.state.emitFlushRequest({ requestId: "r1", sessionId: "s1", engineRunId: "other", cutoff: null });
    await flushMicrotasks();
    expect(h.state.flushCompletes).toHaveLength(0);
    h.state.emitFlushRequest({ requestId: "r2", sessionId: "s1", engineRunId: "run", cutoff: null });
    await flushMicrotasks();
    expect(h.state.flushCompletes[0]).toMatchObject({ requestId: "r2", lastSequenceByChannel: { mic: null, system: null } });
  });
});
```

- [ ] **Step 2: Run** → FAIL (module not found).

- [ ] **Step 3: Implement** `capture-engine.ts`

```ts
import { floatTo16BitPcm } from "@invisible-assistant/overlay-core/audio-math";
import { createVadChannel, DEFAULT_VAD_CONFIG, type VadChannel, type VadSegment } from "@invisible-assistant/overlay-core/vad";
import { audioModeWantsChannel, CAPTURE_CHANNELS, SEGMENT_SAMPLE_RATE, type AudioMode, type CaptureChannel, type CaptureCutoff, type CaptureState, type DesktopApi, type FlushRequest, type PermissionStatus, type SubmittedSegment, type SystemAudioStrategy } from "@shared/types";
import { computeCaptureChannelState, describeAcquisitionError, isPermissionRefusal } from "./capture-state";
import { computeMeterLevel } from "./level-meter";
import { acquireMicStream } from "./mic-capture";
import pcmTapWorkletUrl from "./pcm-tap.worklet?worker&url";
import { acquireSystemAudioStream } from "./system-audio-capture";

const FRAME_SAMPLES = Math.round((SEGMENT_SAMPLE_RATE * DEFAULT_VAD_CONFIG.frameDurationMs) / 1000); // 320
const ANALYSER_FFT_SIZE = 1024;

export interface CaptureErrors { mic: string | null; system: string | null }
export interface CaptureSession { sessionId: string; engineRunId: string }
export interface CaptureEngineSnapshot {
  captureState: CaptureState; micLevel: number; systemLevel: number; isRunning: boolean; isStarting: boolean;
  errors: CaptureErrors; speakingChannels: CaptureChannel[]; session: CaptureSession | null;
}
export interface StartCaptureOptions { audioMode: AudioMode; captureDisplayId: string | null; session: CaptureSession | null }

export interface CaptureEngineDeps {
  api: DesktopApi;
  createAudioContext: () => AudioContext;
  loadWorklet: (context: AudioContext) => Promise<void>;
  createTap: (context: AudioContext, stream: MediaStream, onFrame: (frame: Float32Array) => void) => { disconnect(): void };
  acquireMic: () => Promise<MediaStream>;
  acquireSystem: (strategy: SystemAudioStrategy, sourceId: string | null) => Promise<MediaStream>;
  now: () => number;
  meterIntervalMs: number;
}

export interface CaptureEngine {
  getSnapshot(): CaptureEngineSnapshot;
  subscribe(listener: () => void): () => void;
  start(options: StartCaptureOptions): Promise<void>;
  stop(): void;
  markCutoff(): CaptureCutoff;
  flush(cutoff: CaptureCutoff | null): Promise<Record<CaptureChannel, number | null>>;
  refreshPermissions(): Promise<void>;
}

interface ChannelRig {
  channel: CaptureChannel; stream: MediaStream; analyser: AnalyserNode; buffer: Float32Array<ArrayBuffer>;
  tap: { disconnect(): void }; vad: VadChannel; sequence: number; lastSubmitted: number | null;
  /** Epoch ms at which frame index 0 started — audio time is sample positions from here. */
  clockOriginMs: number;
}

const DEFAULT_DEPS: CaptureEngineDeps = {
  api: undefined as unknown as DesktopApi, // resolved lazily: window.api
  createAudioContext: () => new AudioContext({ sampleRate: SEGMENT_SAMPLE_RATE }),
  loadWorklet: (context) => context.audioWorklet.addModule(pcmTapWorkletUrl),
  createTap: (context, stream, onFrame) => {
    const node = new AudioWorkletNode(context, "pcm-tap", { numberOfInputs: 1, numberOfOutputs: 0 });
    context.createMediaStreamSource(stream).connect(node);
    node.port.onmessage = (event: MessageEvent<Float32Array>) => onFrame(event.data);
    return { disconnect: () => { node.port.onmessage = null; node.disconnect(); } };
  },
  acquireMic: acquireMicStream,
  acquireSystem: acquireSystemAudioStream,
  now: Date.now,
  meterIntervalMs: 100,
};

/**
 * The capture pipeline outside React (spec §9, `media-pipeline.md`'s store
 * pattern): survives tab switches and remounts, owns the streams, the
 * worklet taps and one VAD per channel, and is the only thing that ever
 * calls `transcription.submitSegment`. `useCapture` is a thin binding.
 */
export function createCaptureEngine(overrides: Partial<CaptureEngineDeps> = {}): CaptureEngine {
  const deps: CaptureEngineDeps = { ...DEFAULT_DEPS, ...overrides };
  const api = (): DesktopApi => deps.api ?? window.api;
  const listeners = new Set<() => void>();
  let snapshot: CaptureEngineSnapshot = { captureState: { mic: "available", system: "available" }, micLevel: 0, systemLevel: 0, isRunning: false, isStarting: false, errors: { mic: null, system: null }, speakingChannels: [], session: null };
  let permissionStatus: PermissionStatus | null = null;
  let strategy: SystemAudioStrategy = "unavailable";
  let context: AudioContext | null = null;
  const rigs: Partial<Record<CaptureChannel, ChannelRig>> = {};
  let meterTimer: ReturnType<typeof setInterval> | null = null;
  let refused: Record<CaptureChannel, boolean> = { mic: false, system: false };
  let wanted: Record<CaptureChannel, boolean> = { mic: false, system: false };
  let unsubscribeFlush: (() => void) | null = null;

  const publish = (patch: Partial<CaptureEngineSnapshot>): void => {
    snapshot = { ...snapshot, ...patch };
    for (const listener of listeners) listener();
  };
  const recompute = (): void => {
    publish({
      captureState: {
        mic: computeCaptureChannelState({ supported: true, permission: refused.mic ? "denied" : (permissionStatus?.microphone ?? "not-determined"), requested: snapshot.isRunning && wanted.mic, acquired: rigs.mic !== undefined }),
        system: computeCaptureChannelState({ supported: strategy !== "unavailable", permission: refused.system ? "denied" : (permissionStatus?.screen ?? "not-determined"), requested: snapshot.isRunning && wanted.system, acquired: rigs.system !== undefined }),
      },
    });
  };
  const reportCaptureState = (): void => {
    const session = snapshot.session;
    if (!session) return;
    void api().transcription.reportCaptureState({ sessionId: session.sessionId, engineRunId: session.engineRunId, speakingChannels: snapshot.speakingChannels, captureErrors: snapshot.errors });
  };
  const setSpeaking = (channel: CaptureChannel, speaking: boolean): void => {
    const current = new Set(snapshot.speakingChannels);
    if (speaking) current.add(channel); else current.delete(channel);
    const next = CAPTURE_CHANNELS.filter((c) => current.has(c));
    if (next.join() !== snapshot.speakingChannels.join()) { publish({ speakingChannels: next }); reportCaptureState(); }
  };

  const submit = async (rig: ChannelRig, segment: VadSegment): Promise<void> => {
    const session = snapshot.session;
    if (!session) return;
    const startSample = segment.startFrameIndex * FRAME_SAMPLES;
    const endSample = (segment.endFrameIndex + 1) * FRAME_SAMPLES;
    const samples = new Float32Array(segment.frames.length * FRAME_SAMPLES);
    segment.frames.forEach((frame, i) => samples.set(frame, i * FRAME_SAMPLES));
    const startedAt = Math.round(rig.clockOriginMs + (startSample / SEGMENT_SAMPLE_RATE) * 1000);
    const closedAt = Math.round(rig.clockOriginMs + (endSample / SEGMENT_SAMPLE_RATE) * 1000);
    const sequence = rig.sequence;
    rig.sequence += 1;
    const submitted: SubmittedSegment = { sessionId: session.sessionId, engineRunId: session.engineRunId, channel: rig.channel, sequence, startSample, endSample, startedAt, closedAt, emittedAt: deps.now(), endReason: segment.endReason, sampleRate: SEGMENT_SAMPLE_RATE, pcm16: floatTo16BitPcm(samples) };
    const result = await api().transcription.submitSegment(submitted);
    if (result.accepted) rig.lastSubmitted = sequence;
  };

  const onFrame = (rig: ChannelRig, frame: Float32Array): void => {
    const closed = rig.vad.pushFrame(frame);
    const open = rig.vad.lastFrameIndex() >= 0 && !closed && isSpeaking(rig.vad);
    setSpeaking(rig.channel, open);
    if (closed) void submit(rig, closed);
  };
  // `VadChannel` exposes no mode; track it from what pushFrame/flush return plus the config's onset rule:
  const speakingByChannel: Record<CaptureChannel, boolean> = { mic: false, system: false };
  function isSpeaking(vad: VadChannel): boolean { return speakingByChannel[vad.channel as CaptureChannel]; }

  const buildRig = async (channel: CaptureChannel, stream: MediaStream): Promise<ChannelRig> => {
    const ctx = context!;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = ANALYSER_FFT_SIZE;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const rig: ChannelRig = { channel, stream, analyser, buffer: new Float32Array(analyser.fftSize), tap: { disconnect: () => {} }, vad: createVadChannel(channel), sequence: 0, lastSubmitted: null, clockOriginMs: deps.now() };
    rig.tap = deps.createTap(ctx, stream, (frame) => {
      const rms = Math.hypot(...frame) / Math.sqrt(frame.length || 1);
      const before = speakingByChannel[channel];
      const closed = rig.vad.pushFrame(frame);
      // Speaking = a segment is open: it opens on onset (rms above threshold, confirmed) and closes when a segment is returned.
      speakingByChannel[channel] = closed ? false : before || rms >= DEFAULT_VAD_CONFIG.onsetRmsThreshold;
      setSpeaking(channel, speakingByChannel[channel]);
      if (closed) void submit(rig, closed);
    });
    return rig;
  };
  void onFrame; void isSpeaking;

  const teardownRig = (rig: ChannelRig | undefined): void => {
    if (!rig) return;
    rig.tap.disconnect();
    for (const track of rig.stream.getTracks()) track.stop();
    rig.analyser.disconnect();
  };

  const engine: CaptureEngine = {
    getSnapshot: () => snapshot,
    subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },

    refreshPermissions: async () => {
      permissionStatus = await api().permissions.check();
      recompute();
    },

    start: async ({ audioMode, captureDisplayId, session }) => {
      if (snapshot.isRunning || snapshot.isStarting) return;
      publish({ isStarting: true, errors: { mic: null, system: null }, session });
      strategy = await api().capture.getSystemAudioStrategy();
      context = deps.createAudioContext();
      await deps.loadWorklet(context);
      wanted = { mic: audioModeWantsChannel(audioMode, "mic"), system: audioModeWantsChannel(audioMode, "system") };
      refused = { mic: false, system: false };
      const errors: CaptureErrors = { mic: null, system: null };
      if (wanted.mic) {
        try { rigs.mic = await buildRig("mic", await deps.acquireMic()); } catch (error) { errors.mic = describeAcquisitionError(error); refused.mic = isPermissionRefusal(error); }
      }
      if (wanted.system) {
        try {
          let sourceId: string | null = null;
          if (strategy === "desktop-capturer-legacy") sourceId = (await api().capture.getScreenSource(captureDisplayId))?.id ?? null;
          rigs.system = await buildRig("system", await deps.acquireSystem(strategy, sourceId));
        } catch (error) { errors.system = describeAcquisitionError(error); refused.system = isPermissionRefusal(error); }
      }
      publish({ errors });
      void engine.refreshPermissions();
      if (!rigs.mic && !rigs.system) {
        void context.close(); context = null;
        publish({ isStarting: false, isRunning: false });
        recompute(); reportCaptureState();
        return;
      }
      meterTimer = setInterval(() => {
        const read = (rig?: ChannelRig) => { if (!rig) return 0; rig.analyser.getFloatTimeDomainData(rig.buffer); return computeMeterLevel(rig.buffer); };
        publish({ micLevel: read(rigs.mic), systemLevel: read(rigs.system) });
      }, deps.meterIntervalMs);
      unsubscribeFlush = api().transcription.onFlushRequest((request: FlushRequest) => {
        const current = snapshot.session;
        if (!current || request.engineRunId !== current.engineRunId || request.sessionId !== current.sessionId) return;
        void engine.flush(request.cutoff).then((lastSequenceByChannel) =>
          api().transcription.flushComplete({ requestId: request.requestId, sessionId: current.sessionId, engineRunId: current.engineRunId, lastSequenceByChannel }));
      });
      publish({ isStarting: false, isRunning: true });
      recompute(); reportCaptureState();
    },

    stop: () => {
      if (meterTimer) { clearInterval(meterTimer); meterTimer = null; }
      unsubscribeFlush?.(); unsubscribeFlush = null;
      teardownRig(rigs.mic); teardownRig(rigs.system);
      delete rigs.mic; delete rigs.system;
      void context?.close(); context = null;
      speakingByChannel.mic = false; speakingByChannel.system = false;
      publish({ isRunning: false, isStarting: false, micLevel: 0, systemLevel: 0, speakingChannels: [], session: null });
      recompute();
    },

    markCutoff: () => ({ atEpochMs: deps.now(), lastFrameIndexByChannel: { mic: rigs.mic?.vad.lastFrameIndex() ?? -1, system: rigs.system?.vad.lastFrameIndex() ?? -1 } }),

    flush: async (cutoff) => {
      const effective = cutoff ?? engine.markCutoff();
      const submissions: Promise<void>[] = [];
      for (const channel of CAPTURE_CHANNELS) {
        const rig = rigs[channel];
        if (!rig) continue;
        const closed = rig.vad.flush(effective.lastFrameIndexByChannel[channel] ?? -1);
        if (closed) {
          submissions.push(submit(rig, closed));
          // The remainder (frames after the cutoff) stays open in the VAD; speaking stays as-is.
        }
      }
      await Promise.all(submissions);
      return { mic: rigs.mic?.lastSubmitted ?? null, system: rigs.system?.lastSubmitted ?? null };
    },
  };
  return engine;
}

export const captureEngine: CaptureEngine = createCaptureEngine();
```

Then delete the unused `onFrame`/`isSpeaking` helpers if the simplified tap callback above is kept (they exist only to show the intended split; the tap callback is the single source of truth for "speaking").

Rewrite `use-capture.ts` as the binding:

```ts
import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { CaptureState } from "@shared/types";
import { useSettings } from "@renderer/app/settings-context";
import { captureEngine, type CaptureErrors, type CaptureSession } from "./capture-engine";

export type { CaptureErrors } from "./capture-engine";
export interface UseCaptureResult {
  captureState: CaptureState; micLevel: number; systemLevel: number; isRunning: boolean; isStarting: boolean; errors: CaptureErrors;
  start: (session?: CaptureSession | null) => Promise<void>;
  stop: () => void;
}

/** Thin `useSyncExternalStore` binding over the module singleton (spec §9). Same return shape as before, so `CapturePanel` and its tests are unchanged. */
export function useCapture(): UseCaptureResult {
  const { settings } = useSettings();
  const snapshot = useSyncExternalStore(captureEngine.subscribe, captureEngine.getSnapshot, captureEngine.getSnapshot);

  useEffect(() => {
    void captureEngine.refreshPermissions();
    const refresh = (): void => { void captureEngine.refreshPermissions(); };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  const start = useCallback(
    (session: CaptureSession | null = null) => captureEngine.start({ audioMode: settings.audioMode, captureDisplayId: settings.captureDisplayId, session }),
    [settings.audioMode, settings.captureDisplayId],
  );
  return { captureState: snapshot.captureState, micLevel: snapshot.micLevel, systemLevel: snapshot.systemLevel, isRunning: snapshot.isRunning, isStarting: snapshot.isStarting, errors: snapshot.errors, start, stop: captureEngine.stop };
}
```

The unmount effect that stopped capture is gone on purpose — that is the defect §9 fixes.

- [ ] **Step 4: Keep `capture-panel.test.tsx` green**

Its `FakeAudioContext` needs `audioWorklet: { addModule: async () => {} }`, and the test needs `vi.stubGlobal("AudioWorkletNode", class { port = { onmessage: null }; disconnect() {} })` plus `vi.mock("./pcm-tap.worklet?worker&url", () => ({ default: "worklet.js" }))`. Because the singleton now survives between tests, add `afterEach(() => captureEngine.stop())`.

- [ ] **Step 5: Run** `cd apps/desktop && bun run test` → PASS (both projects). **Step 6: Commit** `feat(desktop): capture engine singleton with VAD, segment submission, cutoff and flush`.

---

### Task 15: renderer — session integration, engine status line, inert capture card, i18n

Spec §7 (start/close rows, "What closing loses"), §8.

**Files:**

- Create: `apps/desktop/src/renderer/src/features/transcription/use-transcription-state.ts`
- Modify: `apps/desktop/src/renderer/src/features/session/session-controls.tsx`, `apps/desktop/src/renderer/src/features/capture/capture-panel.tsx`, `apps/desktop/src/renderer/src/features/thread/live-thread-panel.tsx`, `packages/i18n/messages/en.json`, `packages/i18n/messages/es.json`
- Test: `apps/desktop/src/renderer/src/features/transcription/use-transcription-state.test.ts`, extend `session-controls.test.tsx`, `capture-panel.test.tsx`, `live-thread-panel.test.tsx`

**Interfaces:**

- Consumes: `captureEngine` (Task 14), `window.api.transcription.getState/onStateChanged` (Task 6).
- Produces: `useTranscriptionState(): TranscriptionEngineState` (seeded from `getState()`, updated by broadcasts).

- [ ] **Step 1: Add the i18n keys** (both files; `es.json` values in Spanish)

`en.json`, inside `session`: `"startingTranscription": "Preparing transcription…"`, `"closePending": "Close session ({count} processing)"`, `"closeWarning": "Unfinished transcription will be discarded."`. Inside `capture`: `"managedBySession": "Managed by the session"`. New namespace `transcription`:

```json
"transcription": {
  "preparing": "Preparing transcription…",
  "listening": "Listening",
  "processing": "{count} segments processing",
  "speaking": "Speech in progress",
  "stopped": "Transcription off",
  "error": "Transcription unavailable: {detail}"
}
```

`es.json` equivalents: `"Preparando transcripción…"`, `"Finalizar sesión ({count} en proceso)"`, `"La transcripción pendiente se descartará."`, `"Gestionado por la sesión"`, and `transcription`: `"Preparando transcripción…"`, `"Escuchando"`, `"{count} segmentos en proceso"`, `"Hablando"`, `"Transcripción apagada"`, `"Transcripción no disponible: {detail}"`.

- [ ] **Step 2: Write the failing tests**

`use-transcription-state.test.ts`:

```ts
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { useTranscriptionState } from "./use-transcription-state";

describe("useTranscriptionState", () => {
  it("seeds from getState and follows broadcasts", async () => {
    const state = installFakeApi({ transcriptionState: { status: "preparing" } });
    const { result } = renderHook(() => useTranscriptionState());
    await waitFor(() => expect(result.current.status).toBe("preparing"));
    act(() => state.emitTranscriptionState({ ...state.transcriptionState, status: "ready", queueDepth: 2 }));
    expect(result.current).toMatchObject({ status: "ready", queueDepth: 2 });
  });
});
```

`session-controls.test.tsx` additions: starting a session calls `captureEngine.start` with the session and the run id read from `transcription.getState()` (stub `captureEngine` via `vi.spyOn(captureEngine, "start")`); closing calls `captureEngine.stop` **before** `session.close` resolves; when `transcriptionState.queueDepth + inFlight > 0` the Close button reads `Close session (3 processing)` and the warning text is visible.

`capture-panel.test.tsx` addition: with `currentSession` seeded, the Start/Stop buttons are absent and the text "Managed by the session" is present.

`live-thread-panel.test.tsx` additions: renders "Preparing transcription…" for `status: "preparing"`, "Listening" for `ready` with an empty queue, "2 segments processing" for `queueDepth: 2`, "Speech in progress" when `speakingChannels: ["mic"]` even with `queueDepth: 0`, and the `detail` text for `error`.

- [ ] **Step 3: Implement**

`use-transcription-state.ts`:

```ts
import { useEffect, useState } from "react";
import type { TranscriptionEngineState } from "@shared/types";

const INITIAL: TranscriptionEngineState = { status: "stopped", engineRunId: null, modelId: "", detail: null, queueDepth: 0, inFlight: false, speakingChannels: [], droppedCount: 0 };

export function useTranscriptionState(): TranscriptionEngineState {
  const [state, setState] = useState<TranscriptionEngineState>(INITIAL);
  useEffect(() => {
    let cancelled = false;
    void window.api.transcription.getState().then((seeded) => { if (!cancelled) setState(seeded); });
    const unsubscribe = window.api.transcription.onStateChanged(setState);
    return () => { cancelled = true; unsubscribe(); };
  }, []);
  return state;
}
```

`session-controls.tsx` — `handleStart`/`handleClose` become:

```ts
  const handleStart = async (): Promise<void> => {
    if (!effectiveSlug || busy) return;
    setBusy(true);
    try {
      await start(effectiveSlug);
      const current = await window.api.session.getCurrent();
      const engine = await window.api.transcription.getState();
      if (current && engine.engineRunId) {
        await captureEngine.start({ audioMode: settings.audioMode, captureDisplayId: settings.captureDisplayId, session: { sessionId: current.sessionId, engineRunId: engine.engineRunId } });
      }
    } finally { setBusy(false); }
  };
  const handleClose = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try { captureEngine.stop(); await close(); } finally { setBusy(false); }
  };
```

with `const { settings } = useSettings();` and `const engine = useTranscriptionState();` and `const processing = engine.queueDepth + (engine.inFlight ? 1 : 0);`. The Close button label: `processing > 0 ? t("session.closePending", { count: processing }) : t("session.closeButton")`, and under it `{processing > 0 && <p className={styles.digestStatus}>{t("session.closeWarning")}</p>}`.

`capture-panel.tsx` — read `useSession().currentSession`; when non-null, render `<p className={styles.hint}>{t("capture.managedBySession")}</p>` instead of the Start/Stop buttons and put `inert` on the controls container (`<div className={styles.controls} inert={sessionActive || undefined}>`).

`live-thread-panel.tsx` — after `<SessionControls />`:

```tsx
      <EngineStatusLine />
```

with, in the same file:

```tsx
function EngineStatusLine() {
  const t = useTranslations();
  const engine = useTranscriptionState();
  const processing = engine.queueDepth + (engine.inFlight ? 1 : 0);
  const parts: string[] = [];
  if (engine.status === "preparing") parts.push(t("transcription.preparing"));
  else if (engine.status === "ready") parts.push(processing > 0 ? t("transcription.processing", { count: processing }) : t("transcription.listening"));
  else if (engine.status === "error") parts.push(t("transcription.error", { detail: engine.detail ?? "" }));
  else parts.push(t("transcription.stopped"));
  if (engine.speakingChannels.length > 0) parts.push(t("transcription.speaking"));
  return <p className={styles.engineStatus} role="status" data-testid="engine-status" data-status={engine.status}>{parts.join(" · ")}</p>;
}
```

Add `.engineStatus` to `live-thread-panel.module.css` (small, muted text). Settings: in `packages/i18n/messages/en.json` change `"transcriptionModeLocalWhisper": "Local Whisper (not built yet)"` to `"Local Whisper"` (and the Spanish equivalent).

- [ ] **Step 4: Run** `cd apps/desktop && bun run test` and `cd packages/i18n && bun run test` (the i18n package has a key-parity test) → PASS. **Step 5: Commit** `feat(desktop): session start/close drive capture; engine status line; inert capture card during a session`.

---

### Task 16: renderer — Ask freezes the cutoff and handles "recent speech still processing"

Spec §7 "Ask", "Review refinements" 1.

**Files:**

- Modify: `apps/desktop/src/renderer/src/features/ask/use-ask.ts`, `apps/desktop/src/renderer/src/features/ask/ask-panel.tsx`, `packages/i18n/messages/{en,es}.json`
- Test: `apps/desktop/src/renderer/src/features/ask/use-ask.test.ts`, `ask-panel.test.tsx`

**Interfaces:**

- Consumes: `captureEngine.markCutoff()` (Task 14), `window.api.ask.resolvePending` (Task 6).
- Produces: `AskStatus` gains `"context-incomplete" | "cancelled"`; `AskState` gains `pendingSegments: number`; `useAsk()` returns `resolvePending(decision)`.

- [ ] **Step 1: i18n keys** under `ask`: `"contextIncomplete": "Recent speech is still processing ({count} pending). {reason}"`, `"keepWaiting": "Keep waiting"`, `"answerNow": "Answer with available context"`, `"cancel": "Cancel"`, `"cancelled": "Cancelled."` (Spanish: `"Aún se está procesando lo último que se dijo ({count} pendientes). {reason}"`, `"Seguir esperando"`, `"Responder con lo disponible"`, `"Cancelar"`, `"Cancelado."`).

- [ ] **Step 2: Write the failing tests**

`use-ask.test.ts` additions:

```ts
  it("sends the capture cutoff frozen at activation with the request", async () => {
    const state = installFakeApi();
    vi.spyOn(captureEngine, "markCutoff").mockReturnValue({ atEpochMs: 5, lastFrameIndexByChannel: { mic: 3, system: -1 } });
    const { result } = renderHook(() => useAsk());
    act(() => result.current.ask("interview", "q"));
    await waitFor(() => expect(state.askCalls[0]?.captureCutoff).toEqual({ atEpochMs: 5, lastFrameIndexByChannel: { mic: 3, system: -1 } }));
  });

  it("enters context-incomplete on that event and resolvePending forwards the decision for the active ask", async () => {
    const state = installFakeApi({ askEvents: [{ type: "context-incomplete", pendingSegments: 2, reason: "2 pending" }] });
    const { result } = renderHook(() => useAsk());
    act(() => result.current.ask("interview", "q"));
    await waitFor(() => expect(result.current.state).toMatchObject({ status: "context-incomplete", pendingSegments: 2 }));
    act(() => result.current.resolvePending("proceed"));
    await waitFor(() => expect(state.resolvePendingCalls).toEqual([{ askId: "fake-ask-1", decision: "proceed" }]));
    expect(result.current.state.status).toBe("streaming");
  });
```

`ask-panel.test.tsx` addition: with `askEvents: [{ type: "context-incomplete", … }]`, after asking, three buttons "Keep waiting" / "Answer with available context" / "Cancel" are visible; clicking "Cancel" calls `resolvePending` with `cancel`.

- [ ] **Step 3: Implement**

`use-ask.ts`:

```ts
export type AskStatus = "idle" | "streaming" | "context-incomplete" | "done" | "error" | "refused" | "cancelled";
export interface AskState { status: AskStatus; text: string; message: string | null; toolCalls: {...}[]; pendingSegments: number }
// in applyAskEvent:
    case "context-incomplete":
      return { ...previous, status: "context-incomplete", pendingSegments: event.pendingSegments, message: event.reason };
    case "cancelled":
      return { ...previous, status: "cancelled" };
// in ask():
      const captureCutoff = captureEngine.getSnapshot().isRunning ? captureEngine.markCutoff() : null;
      void window.api.ask.ask({ profileSlug, question, imageRef, captureCutoff }).then(...)
// new:
  const resolvePending = useCallback((decision: AskPendingDecision): void => {
    const askId = activeAskId.current;
    if (!askId) return;
    setState((previous) => ({ ...previous, status: "streaming", message: null }));
    void window.api.ask.resolvePending(askId, decision);
  }, []);
  return { state, ask, resolvePending };
```

`ask-panel.tsx` — below the existing notices:

```tsx
      {state.status === "context-incomplete" && (
        <div className={styles.notice} role="alert">
          <p>{t("ask.contextIncomplete", { count: state.pendingSegments, reason: state.message ?? "" })}</p>
          <Button type="button" variant="secondary" onClick={() => resolvePending("wait")}>{t("ask.keepWaiting")}</Button>
          <Button type="button" variant="primary" onClick={() => resolvePending("proceed")}>{t("ask.answerNow")}</Button>
          <Button type="button" variant="secondary" onClick={() => resolvePending("cancel")}>{t("ask.cancel")}</Button>
        </div>
      )}
      {state.status === "cancelled" && <p className={styles.notice}>{t("ask.cancelled")}</p>}
```

and `isAsking = state.status === "streaming" || state.status === "context-incomplete"`.

- [ ] **Step 4: Run** `bun run test` → PASS. **Step 5: Commit** `feat(desktop): Ask sends the capture cutoff and offers wait / answer / cancel when recent speech is pending`.

---

### Task 17: setup script for the local runtime, provenance ledger rows

Spec "Setup script (owner-only, until Plan 2)"; ADR-0012 Stage 1.

**Files:**

- Create: `apps/desktop/scripts/setup-local-runtimes.sh`
- Modify: `apps/desktop/package.json` (script `runtimes:setup`), `docs/provenance-ledger.md`
- Test: manual run on this machine (recorded in Task 20's progress entry); `bash -n` syntax check in the pre-commit hook is enough for CI.

- [ ] **Step 1: Write the script**

```bash
#!/usr/bin/env bash
# Builds whisper-server from the pinned whisper.cpp tag and places Whisper
# model weights where the app's runtime locator looks (ADR-0012 Stage 1).
# macOS arm64 only. Usage:
#   scripts/setup-local-runtimes.sh --user-data "<userData>" [--model large-v3-turbo] [--model small.en] [--from-old-config <dir>]
set -euo pipefail

WHISPER_TAG="v1.9.2"
# Hugging Face revision of ggerganov/whisper.cpp pinned at implementation time
# (git commit SHA of the model repo, from the file's page). Update deliberately.
HF_REVISION="__PIN_AT_IMPLEMENTATION__"
# SHA-256 per model file, from the Hugging Face LFS metadata for that exact revision.
declare -A MODEL_SHA256=(
  ["large-v3-turbo"]="__PIN_AT_IMPLEMENTATION__"
  ["small.en"]="__PIN_AT_IMPLEMENTATION__"
)

USER_DATA=""; MODELS=(); FROM_OLD_CONFIG=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --user-data) USER_DATA="$2"; shift 2 ;;
    --model) MODELS+=("$2"); shift 2 ;;
    --from-old-config) FROM_OLD_CONFIG="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
[[ -n "$USER_DATA" ]] || { echo "--user-data is required (Electron's app.getPath('userData'))" >&2; exit 2; }
[[ ${#MODELS[@]} -gt 0 ]] || MODELS=("large-v3-turbo")
[[ "$(uname -s)-$(uname -m)" == "Darwin-arm64" ]] || { echo "this script targets macOS arm64 only" >&2; exit 1; }
command -v cmake >/dev/null || { echo "cmake is required: brew install cmake" >&2; exit 1; }

RUNTIME_DIR="$USER_DATA/runtimes/whisper-server/$WHISPER_TAG"
MODEL_DIR="$USER_DATA/models/whisper"
mkdir -p "$RUNTIME_DIR" "$MODEL_DIR"

if [[ ! -x "$RUNTIME_DIR/whisper-server" ]]; then
  WORK="$(mktemp -d)"
  trap 'rm -rf "$WORK"' EXIT
  git clone --depth 1 --branch "$WHISPER_TAG" https://github.com/ggml-org/whisper.cpp.git "$WORK/whisper.cpp"
  cmake -S "$WORK/whisper.cpp" -B "$WORK/build" -DWHISPER_BUILD_SERVER=ON -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_EXAMPLES=ON -DCMAKE_BUILD_TYPE=Release
  cmake --build "$WORK/build" --config Release --target whisper-server -j
  cp "$WORK/build/bin/whisper-server" "$RUNTIME_DIR/whisper-server"
  chmod +x "$RUNTIME_DIR/whisper-server"
fi
echo "whisper-server: $RUNTIME_DIR/whisper-server"

for MODEL in "${MODELS[@]}"; do
  FILE="ggml-$MODEL.bin"; TARGET="$MODEL_DIR/$FILE"; EXPECTED="${MODEL_SHA256[$MODEL]:-}"
  [[ -n "$EXPECTED" ]] || { echo "no pinned checksum for model $MODEL" >&2; exit 1; }
  if [[ ! -f "$TARGET" ]]; then
    if [[ -n "$FROM_OLD_CONFIG" && -f "$FROM_OLD_CONFIG/models/whisper/$FILE" ]]; then
      cp "$FROM_OLD_CONFIG/models/whisper/$FILE" "$TARGET.partial"
    else
      curl -L -C - --fail -o "$TARGET.partial" "https://huggingface.co/ggerganov/whisper.cpp/resolve/$HF_REVISION/$FILE"
    fi
    ACTUAL="$(shasum -a 256 "$TARGET.partial" | cut -d' ' -f1)"
    if [[ "$ACTUAL" != "$EXPECTED" ]]; then rm -f "$TARGET.partial"; echo "checksum mismatch for $FILE: $ACTUAL" >&2; exit 1; fi
    mv "$TARGET.partial" "$TARGET"
  fi
  echo "model: $TARGET"
done
```

Replace every `__PIN_AT_IMPLEMENTATION__` with the real values _when implementing this task_: open the model file's page on Hugging Face for `ggerganov/whisper.cpp`, take the commit SHA of the current `main` and the LFS `sha256` shown for each file, and record both in the commit message. The script refuses to run while any placeholder remains (an empty-looking SHA never matches), so the placeholders cannot ship silently.

Add to `apps/desktop/package.json` `scripts`: `"runtimes:setup": "bash scripts/setup-local-runtimes.sh"`.

- [ ] **Step 2: Run it on this machine**

```bash
cd apps/desktop && bun run runtimes:setup -- --user-data "$HOME/Library/Application Support/desktop" --model large-v3-turbo --model small.en --from-old-config "$HOME/Library/Application Support/cheating-daddy-config"
```

Expected: the build takes a few minutes; two `model:` lines and one `whisper-server:` line print; `ls -la "$HOME/Library/Application Support/desktop/runtimes/whisper-server/v1.9.2"` shows the binary. Then prove the "installed runtime is launched from outside its build directory" acceptance case: `"$HOME/Library/Application Support/desktop/runtimes/whisper-server/v1.9.2/whisper-server" -m "$HOME/Library/Application Support/desktop/models/whisper/ggml-large-v3-turbo.bin" --port 8099 &` then `curl -s localhost:8099/health` → `{"status":"ok"}`; kill it.

- [ ] **Step 3: Provenance ledger rows** (`docs/provenance-ledger.md` table):

| `whisper-server` (built from `ggml-org/whisper.cpp` `v1.9.2`) | github.com/ggml-org/whisper.cpp | MIT | Built from source at a pinned tag by `apps/desktop/scripts/setup-local-runtimes.sh`; not redistributed yet (ADR-0012 Stage 1) | — | Phase 11 |
| Whisper GGML weights `large-v3-turbo`, `small.en` | huggingface.co/ggerganov/whisper.cpp (revision pinned in the script) | MIT (whisper.cpp conversion of OpenAI's MIT Whisper) | Downloaded/verified by SHA-256, never bundled | — | Phase 11 |

Also change the existing `TanStack AI (exact version TBD)` row to `@tanstack/ai@0.53.0` (it is pinned now).

- [ ] **Step 4: Commit** `chore(desktop): local runtime setup script for whisper-server and models; ledger rows`.

---

### Task 18: benchmark harness (throughput, paced real-time, accuracy, VAD sweep)

Spec "Benchmark harness", §10. Reuses the locator, process module and port — never a second code path.

**Files:**

- Create: `apps/desktop/scripts/bench-stt.ts`, `apps/desktop/scripts/bench-stt.test.ts`
- Modify: `apps/desktop/package.json` (`"bench:stt": "bun scripts/bench-stt.ts"`), `.gitignore` (`apps/desktop/bench-fixtures/`)

**Interfaces:**

- Consumes: `resolveWhisperRuntime`, `startWhisperServer`, `createWhisperServerTranscription`, `TranscriptionService` (with a fake `appendAndBroadcast`), `chunkIntoFrames`/`createVadChannel`/`DEFAULT_VAD_CONFIG`, `decodeWav`, `wordErrorRate`.
- Produces (pure, tested): `parseBenchArgs(argv: string[]): BenchOptions`, `summarize(latenciesMs: number[]): { median: number; p95: number; max: number }`, `paceFrames(frames, frameDurationMs, sink, sleep): Promise<void>`.

CLI:

```text
bun scripts/bench-stt.ts throughput --user-data <dir> --model large-v3-turbo --wav fixtures/them.wav
bun scripts/bench-stt.ts realtime   --user-data <dir> --model large-v3-turbo --mic fixtures/me.wav --system fixtures/them.wav [--silence-ms 560] [--max-seconds 6]
bun scripts/bench-stt.ts accuracy   --user-data <dir> --model small.en --wav fixtures/them.wav --reference fixtures/them.txt
bun scripts/bench-stt.ts sweep      --user-data <dir> --model large-v3-turbo --mic ... --system ...   # silence 350/560/750 × max 4/6/12
```

- [ ] **Step 1: Write the failing tests** for the pure parts

```ts
import { describe, expect, it } from "vitest";
import { paceFrames, parseBenchArgs, summarize } from "./bench-stt";

describe("bench-stt helpers", () => {
  it("parses a realtime invocation with VAD overrides", () => {
    expect(parseBenchArgs(["realtime", "--user-data", "/u", "--model", "small.en", "--mic", "a.wav", "--system", "b.wav", "--silence-ms", "350", "--max-seconds", "4"]))
      .toEqual({ mode: "realtime", userData: "/u", modelId: "small.en", mic: "a.wav", system: "b.wav", wav: null, reference: null, silenceMs: 350, maxSeconds: 4 });
  });
  it("rejects an unknown mode", () => {
    expect(() => parseBenchArgs(["fly"])).toThrow(/mode/);
  });
  it("summarize reports median, p95 and max", () => {
    expect(summarize([100, 200, 300, 400, 1000])).toEqual({ median: 300, p95: 1000, max: 1000 });
  });
  it("paceFrames delivers frames at wall-clock cadence using the injected sleep", async () => {
    const waits: number[] = []; const delivered: number[] = [];
    await paceFrames([new Float32Array(1), new Float32Array(1), new Float32Array(1)], 20, (f, i) => delivered.push(i), async (ms) => { waits.push(ms); });
    expect(delivered).toEqual([0, 1, 2]);
    expect(waits).toEqual([20, 20, 20]);
  });
});
```

- [ ] **Step 2: Run** `cd apps/desktop && bun run test -- bench-stt` → FAIL. (Add `scripts/**/*.test.ts` to `vitest.config.ts`'s `main` project `include` and to `tsconfig.node.json`'s `include`.)

- [ ] **Step 3: Implement** `bench-stt.ts` (pure helpers exported; the CLI runs only when `import.meta.main`)

```ts
import { readFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { floatTo16BitPcm } from "@invisible-assistant/overlay-core/audio-math";
import { decodeWav } from "@invisible-assistant/overlay-core/testing";
import { chunkIntoFrames, createVadChannel, DEFAULT_VAD_CONFIG, type VadConfig } from "@invisible-assistant/overlay-core/vad";
import { encodeWav16 } from "@invisible-assistant/overlay-core/wav";
import { wordErrorRate } from "@invisible-assistant/overlay-core/wer";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { resolveWhisperRuntime } from "../src/main/transcription/runtime-locator";
import { startWhisperServer } from "../src/main/transcription/whisper-process";
import { createWhisperServerTranscription } from "../src/main/transcription/whisper-server-transcription";
import { TranscriptionService } from "../src/main/transcription/transcription-service";

export type BenchMode = "throughput" | "realtime" | "accuracy" | "sweep";
export interface BenchOptions { mode: BenchMode; userData: string; modelId: string; wav: string | null; mic: string | null; system: string | null; reference: string | null; silenceMs: number; maxSeconds: number }

export function parseBenchArgs(argv: string[]): BenchOptions {
  const [mode, ...rest] = argv;
  if (mode !== "throughput" && mode !== "realtime" && mode !== "accuracy" && mode !== "sweep") throw new Error(`unknown mode "${mode}"; expected throughput | realtime | accuracy | sweep`);
  const get = (flag: string): string | null => { const i = rest.indexOf(flag); return i >= 0 ? (rest[i + 1] ?? null) : null; };
  const userData = get("--user-data"); if (!userData) throw new Error("--user-data is required");
  return {
    mode, userData, modelId: get("--model") ?? "large-v3-turbo", wav: get("--wav"), mic: get("--mic"), system: get("--system"), reference: get("--reference"),
    silenceMs: Number(get("--silence-ms") ?? DEFAULT_VAD_CONFIG.silenceFramesToEndSegment * DEFAULT_VAD_CONFIG.frameDurationMs),
    maxSeconds: Number(get("--max-seconds") ?? DEFAULT_VAD_CONFIG.maxSegmentSeconds),
  };
}

export function summarize(values: number[]): { median: number; p95: number; max: number } {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)] ?? 0;
  return { median: at(0.5), p95: at(0.95), max: sorted.at(-1) ?? 0 };
}

export async function paceFrames(frames: Float32Array[], frameDurationMs: number, sink: (frame: Float32Array, index: number) => void, sleep: (ms: number) => Promise<void>): Promise<void> {
  for (let i = 0; i < frames.length; i += 1) { sink(frames[i]!, i); await sleep(frameDurationMs); }
}

function vadConfig(options: BenchOptions): VadConfig {
  return { ...DEFAULT_VAD_CONFIG, silenceFramesToEndSegment: Math.round(options.silenceMs / DEFAULT_VAD_CONFIG.frameDurationMs), maxSegmentSeconds: options.maxSeconds };
}

async function rssMb(pid: number): Promise<number> {
  const { stdout } = await promisify(execFile)("ps", ["-o", "rss=", "-p", String(pid)]);
  return Math.round(Number(stdout.trim()) / 1024);
}

async function withServer<T>(options: BenchOptions, body: (baseUrl: string, pid: number) => Promise<T>): Promise<T> {
  const resolution = await resolveWhisperRuntime(options.userData, options.modelId);
  if (!resolution.ok) throw new Error(resolution.instructions);
  const t0 = performance.now();
  const handle = await startWhisperServer({ binaryPath: resolution.binaryPath, modelPath: resolution.modelPath, userData: options.userData, engineRunId: `bench-${Date.now()}` });
  console.log(`cold start: ${Math.round(performance.now() - t0)} ms; rss after load: ${await rssMb(handle.pid)} MB`);
  try { return await body(handle.baseUrl, handle.pid); } finally { await handle.stop(); }
}

async function loadWav(path: string) { const wav = decodeWav(new Uint8Array(await readFile(path))); if (wav.sampleRate !== 16000) throw new Error(`${path} must be 16 kHz mono`); return wav; }

async function runThroughput(options: BenchOptions): Promise<void> {
  const wav = await loadWav(options.wav!);
  await withServer(options, async (baseUrl, pid) => {
    const port = createWhisperServerTranscription(baseUrl);
    const t0 = performance.now();
    const result = await port.transcribe(encodeWav16(floatTo16BitPcm(wav.samples), 16000));
    const ms = performance.now() - t0; const audioMs = (wav.samples.length / 16000) * 1000;
    console.log(JSON.stringify({ mode: "throughput", model: options.modelId, audioMs, wallMs: Math.round(ms), realTimeRatio: +(audioMs / ms).toFixed(1), rssMb: await rssMb(pid), text: result.text }));
  });
}

async function runRealtime(options: BenchOptions): Promise<void> {
  const config = vadConfig(options);
  const inputs = { mic: options.mic ? await loadWav(options.mic) : null, system: options.system ? await loadWav(options.system) : null };
  await withServer(options, async (baseUrl, pid) => {
    const appended: SessionEvent[] = []; const latencies: number[] = []; const pendingClose = new Map<string, number>(); let peakQueue = 0; let dropped = 0;
    const service = new TranscriptionService({
      userData: options.userData, modelId: options.modelId, getCurrentSessionId: () => "bench",
      appendAndBroadcast: async (event) => { appended.push(event); const key = `${event.kind === "speech" ? event.speaker : "x"}:${event.t}`; const closedAt = pendingClose.get(key); if (closedAt !== undefined) latencies.push(Date.now() - closedAt); },
      onStateChanged: (state) => { peakQueue = Math.max(peakQueue, state.queueDepth); dropped = state.droppedCount; },
      locate: async () => ({ ok: true, binaryPath: "", modelPath: "", modelId: options.modelId }),
      startProcess: async () => ({ pid, port: 0, baseUrl, exited: new Promise(() => {}), stop: async () => {} }),
      cleanupOrphans: async () => "none", createPort: () => createWhisperServerTranscription(baseUrl),
    });
    const { engineRunId } = service.start("bench");
    await new Promise((r) => setTimeout(r, 50));
    const origin = Date.now(); const sequences = { mic: 0, system: 0 };
    const feed = async (channel: "mic" | "system", wav: { samples: Float32Array }) => {
      const vad = createVadChannel(channel, config);
      await paceFrames(chunkIntoFrames(wav.samples, 16000, config.frameDurationMs), config.frameDurationMs, (frame) => {
        const closed = vad.pushFrame(frame);
        if (!closed) return;
        const startSample = closed.startFrameIndex * 320, endSample = (closed.endFrameIndex + 1) * 320;
        const samples = new Float32Array(closed.frames.length * 320); closed.frames.forEach((f, i) => samples.set(f, i * 320));
        const startedAt = Math.round(origin + (startSample / 16) ), closedAt = Math.round(origin + (endSample / 16));
        pendingClose.set(`${channel === "mic" ? "me" : "them"}:${startedAt}`, Date.now());
        service.submit({ sessionId: "bench", engineRunId, channel, sequence: sequences[channel]++, startSample, endSample, startedAt, closedAt, emittedAt: Date.now(), endReason: closed.endReason, sampleRate: 16000, pcm16: floatTo16BitPcm(samples) });
      }, (ms) => new Promise((r) => setTimeout(r, ms)));
    };
    await Promise.all([inputs.mic ? feed("mic", inputs.mic) : null, inputs.system ? feed("system", inputs.system) : null]);
    await service.waitForSettled({ mic: sequences.mic - 1, system: sequences.system - 1 }, 60_000);
    console.log(JSON.stringify({ mode: "realtime", model: options.modelId, silenceMs: options.silenceMs, maxSeconds: options.maxSeconds, segments: appended.length, latencyMs: summarize(latencies), peakQueue, dropped, rssMb: await rssMb(pid) }));
    console.log(appended.map((e) => (e.kind === "speech" ? `${e.speaker}: ${e.text}` : "")).join("\n"));
    await service.stop();
  });
}

async function runAccuracy(options: BenchOptions): Promise<void> {
  const wav = await loadWav(options.wav!); const reference = await readFile(options.reference!, "utf8");
  await withServer(options, async (baseUrl) => {
    const result = await createWhisperServerTranscription(baseUrl).transcribe(encodeWav16(floatTo16BitPcm(wav.samples), 16000));
    console.log(JSON.stringify({ mode: "accuracy", model: options.modelId, ...wordErrorRate(reference, result.text) }));
    console.log("--- hypothesis ---\n" + result.text + "\n--- count meaning-changing errors by hand: names, numbers, negations, conditions, technical terms ---");
  });
}

async function runSweep(options: BenchOptions): Promise<void> {
  for (const silenceMs of [350, 560, 750]) for (const maxSeconds of [4, 6, 12]) await runRealtime({ ...options, silenceMs, maxSeconds });
}

if (import.meta.main) {
  const options = parseBenchArgs(process.argv.slice(2));
  const run = { throughput: runThroughput, realtime: runRealtime, accuracy: runAccuracy, sweep: runSweep }[options.mode];
  run(options).catch((error) => { console.error(error); process.exit(1); });
}
```

Fixtures live in `apps/desktop/bench-fixtures/` (gitignored): the owner's own recordings, resampled to 16 kHz mono with `ffmpeg -i in.m4a -ac 1 -ar 16000 out.wav`, plus a hand-written `*.txt` reference per file.

- [ ] **Step 4: Run** the unit tests → PASS; then a real `throughput` run against the installed runtime → one JSON line prints. **Step 5: Commit** `feat(desktop): STT benchmark harness with throughput, paced real-time, accuracy and VAD sweep modes`.

---

### Task 19: end-to-end replay test in the built app

Spec "Testing" (End to end), exit criteria 1–3. Feeds fixture audio through the _real_ capture engine, worklet-free (the replay path bypasses `getUserMedia` but exercises the VAD, IPC, service, child process and thread rendering), and asserts bubbles appear, survive a tab switch, and that the child is gone after close.

**Files:**

- Modify: `apps/desktop/src/renderer/src/features/capture/capture-engine.ts` (replay path), `apps/desktop/package.json` (`test:e2e:transcription`)
- Create: `apps/desktop/e2e/transcription-replay.spec.ts`, `apps/desktop/e2e/fixtures/replay-them.wav` (a synthetic 16 kHz mono fixture generated by `generateBurstFixture` and committed — 2–3 s of tone bursts; **not** speech, so the assertion is on _a_ `THEM` bubble appearing with non-empty text, and the manual session in Task 20 covers real words)
- Test: extend `capture-engine.test.ts` with one replay case

**Interfaces:**

- Consumes: `window.api.transcription.getReplayFixtures()` (Task 6/11).

- [ ] **Step 1: Replay path in the engine** — at the top of `start()`, after `publish({ isStarting: true, … })`:

```ts
      const fixtures = await api().transcription.getReplayFixtures();
      if (fixtures.length > 0) { await startReplay(fixtures, session); return; }
```

with, inside `createCaptureEngine`:

```ts
  const startReplay = async (fixtures: ReplayFixture[], session: CaptureSession | null): Promise<void> => {
    publish({ session, isStarting: false, isRunning: true, errors: { mic: null, system: null } });
    for (const fixture of fixtures) {
      const samples = new Float32Array(fixture.pcm16.byteLength / 2);
      const view = new DataView(fixture.pcm16.buffer, fixture.pcm16.byteOffset, fixture.pcm16.byteLength);
      for (let i = 0; i < samples.length; i += 1) samples[i] = view.getInt16(i * 2, true) / 32767;
      const rig: ChannelRig = { channel: fixture.channel, stream: { getTracks: () => [] } as unknown as MediaStream, analyser: { disconnect: () => {}, getFloatTimeDomainData: () => {} } as unknown as AnalyserNode, buffer: new Float32Array(1), tap: { disconnect: () => {} }, vad: createVadChannel(fixture.channel), sequence: 0, lastSubmitted: null, clockOriginMs: deps.now() };
      rigs[fixture.channel] = rig;
      const frames = chunkIntoFrames(samples, SEGMENT_SAMPLE_RATE, DEFAULT_VAD_CONFIG.frameDurationMs);
      let index = 0;
      const timer = setInterval(() => {
        const frame = frames[index]; index += 1;
        if (!frame) { clearInterval(timer); return; }
        const closed = rig.vad.pushFrame(frame);
        if (closed) void submit(rig, closed);
      }, DEFAULT_VAD_CONFIG.frameDurationMs);
      replayTimers.push(timer);
    }
    recompute(); reportCaptureState();
  };
```

(`replayTimers: ReturnType<typeof setInterval>[]`, cleared in `stop()`; `chunkIntoFrames` imported from `overlay-core/vad`.) Add the `capture-engine.test.ts` case: with `installFakeApi({ replayFixtures: [{ channel: "system", sampleRate: 16000, pcm16: floatTo16BitPcm(loudOneSecondThenSilence) }] })`, `start(...)` submits one `system` segment without `acquireMic`/`acquireSystem` ever being called.

- [ ] **Step 2: Generate and commit the fixture**

`bun -e 'import { encodeWav, generateBurstFixture } from "@invisible-assistant/overlay-core/testing"; import { writeFileSync } from "node:fs"; const f = generateBurstFixture({ sampleRate: 16000, bursts: [{ startMs: 200, durationMs: 1200 }, { startMs: 1900, durationMs: 800 }], totalMs: 3200 }); writeFileSync("e2e/fixtures/replay-them.wav", encodeWav({ sampleRate: 16000, samples: f.samples }));'` — adapt the option names to `GenerateBurstFixtureOptions` in `testing/audio-fixtures.ts:145`.

- [ ] **Step 3: Write the e2e** `e2e/transcription-replay.spec.ts` (same launch pattern as `capture.spec.ts`)

```ts
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";

const APP_ENTRY = join(__dirname, "../out/main/index.js");
const FIXTURE = join(__dirname, "fixtures", "replay-them.wav");
const RUNTIME_USER_DATA = process.env["OVERLAY_RUNTIME_USER_DATA"] ?? join(process.env["HOME"] ?? "", "Library", "Application Support", "desktop");

test("replayed system audio becomes THEM bubbles, survives a tab switch, and the child is gone after close", async () => {
  test.skip(process.platform !== "darwin", "local runtime is macOS-only in this plan");
  const binary = join(RUNTIME_USER_DATA, "runtimes", "whisper-server", "v1.9.2", "whisper-server");
  test.skip(!existsSync(binary), `whisper-server not installed at ${binary} — run bun run runtimes:setup`);

  const userDataDir = mkdtempSync(join(tmpdir(), "invisible-assistant-e2e-replay-"));
  // The throwaway profile still needs the runtime: symlink the installed layout in.
  execFileSync("ln", ["-s", join(RUNTIME_USER_DATA, "runtimes"), join(userDataDir, "runtimes")]);
  execFileSync("ln", ["-s", join(RUNTIME_USER_DATA, "models"), join(userDataDir, "models")]);
  const args = [APP_ENTRY, `--user-data-dir=${userDataDir}`];
  if (process.env.CI) args.push("--no-sandbox");
  const app = await electron.launch({ args, env: { ...process.env, OVERLAY_REPLAY_WAV_SYSTEM: FIXTURE } });
  try {
    const page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    await page.getByRole("button", { name: "Skip for now" }).click();
    await page.getByRole("button", { name: "Start session" }).click();
    await expect(page.getByTestId("engine-status")).toHaveAttribute("data-status", "ready", { timeout: 60_000 });
    const them = page.locator('[data-speaker="them"]');
    await expect(them.first()).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByRole("button", { name: "Overlay" }).click();
    await expect(them.first()).toBeVisible();
    await expect(page.getByTestId("engine-status")).toHaveAttribute("data-status", "ready");
    const pid = await app.evaluate(async () => (await import("node:fs/promises")).readFile).catch(() => null); // record file read below instead
    const record = JSON.parse(execFileSync("cat", [join(userDataDir, "runtimes", "whisper-server.json")]).toString()) as { pid: number };
    await page.getByRole("button", { name: /Close session/ }).click();
    await expect.poll(() => { try { process.kill(record.pid, 0); return "alive"; } catch { return "gone"; } }, { timeout: 10_000 }).toBe("gone");
    void pid;
  } finally {
    await app.close();
    rmSync(userDataDir, { recursive: true, force: true });
  }
});
```

Remove the unused `pid` line when implementing; the record file is the identity source. Tab button names come from `nav.shell`/`settings.title` messages — read them from `en.json` (`nav.shell` is the Overlay tab's label) and use the exact strings.

Add `"test:e2e:transcription": "bun run build && playwright test e2e/transcription-replay.spec.ts"` to `apps/desktop/package.json`.

- [ ] **Step 4: Run** `cd apps/desktop && bun run test:e2e:transcription` → PASS on this machine (skips with the diagnostic elsewhere). **Step 5: Commit** `test(desktop): replay-mode end-to-end transcription test against the built app`.

---

### Task 20: manual verification, measurements, docs

Spec "Testing" (Manual), "Exit criteria", delivery step 8.

**Files:**

- Modify: `docs/progress.md` (new `## Phase 11 — Plan 1: live transcription pipeline` entry), `docs/execution-plan.md` (Phase 11 checkboxes: "Port allocation, process lifecycle, readiness waiting" → checked; the others stay open with a note pointing at Plans 2–4), `docs/specs/2026-09-04-live-transcription-pipeline-design.md` (replace each estimate with the measured number and a pointer to the progress entry), `docs/adr/0012-local-runtime-binaries.md` (status → accepted, if the product owner has accepted it)

- [ ] **Step 1: Manual session, recorded with evidence**

Run the built app (`bun run build && ./node_modules/.bin/electron out/main/index.js`) with the runtime installed. Record, in order, with screenshots or console excerpts: (1) Start session → status "Preparing transcription…" then "Listening"; (2) play a meeting/video → `THEM` bubbles; speak → `ME` bubbles; (3) without headphones, repeat the video's sentence → the `ME` bubble carries the echo notice; (4) open Settings mid-session, come back → bubbles kept arriving; minimize 30 s → same; (5) press Ask mid-sentence → the words so far appear in the answer's transcript (check the ask payload via a temporary `console.log` in `ask-session.ts`, removed before commit); (6) Close → the Close button showed "(N processing)" if anything was pending; `ps aux | grep whisper-server` → nothing; (7) quit mid-session → same; (8) launch twice → the second exits.

- [ ] **Step 2: Benchmark runs**

`bun run bench:stt throughput`, `accuracy` and `sweep` for `large-v3-turbo` and `small.en` with the owner's fixtures. Paste the JSON lines into the progress entry, plus the hand-counted meaning-changing-error table.

- [ ] **Step 3: Write the progress entry** following the existing entries' shape (date, status, what was built, what was measured, what was deliberately not done, exact commands and outputs). Replace the spec's estimates (`1–2 s`, `2–3 GB`, `3 s` provisional) with the measured values or an explicit "measured: X" note beside them. Mark Phase 11's first deliverable line checked in the execution plan.

- [ ] **Step 4: `bun run verify` at the root and both e2e suites green; commit** `docs: Phase 11 Plan 1 progress entry with measurements; execution plan and spec updated`.

---

## Self-review (run by the plan author before handoff)

**Spec coverage.** §1 → Tasks 0, 13, 14. §2 → Tasks 6, 10 (validation), 11. §3 → Tasks 4, 9. §4 → Tasks 8, 11 (quit, single instance). §5 → Task 7. §6 → Tasks 2, 4, 10, 11 (`appendAndBroadcast`). §7 → Tasks 10 (settle), 11 (session hooks), 12, 14 (cutoff/flush), 15 (close pending), 16 (decision UI). §8 → Task 15. §9 → Task 14. §10 → Task 18 (sweep). Setup script → Task 17. Benchmark → Task 18. Error handling table → Task 10 tests. Testing section → each task's tests + Task 19 + Task 20. Exit criteria 1–6 → Tasks 19–20. "Additional acceptance cases" → covered by Task 10 (empty flush, timeout, stale session, 1 s + 560 ms validation), Task 8 (crash recovery refuses uncertain identity, child still loading via `/health` 503), Task 14 (cutoff excludes later audio, speaking visible with empty queue), Task 11 (launch twice), Task 17 Step 2 (runtime launched outside its build directory).

**Placeholder scan.** The only deliberate placeholders are the `__PIN_AT_IMPLEMENTATION__` values in Task 17's script, which the task instructs to replace with real Hugging Face values and which make the script refuse to run until replaced. No "TBD"/"similar to Task N"/"add validation" steps remain.

**Type consistency.** `SubmittedSegment` fields are identical in Tasks 6, 10 (`validateSegment`), 14 (`submit`) and 18. `TranscriptionEngineState` fields match across Tasks 6, 10, 15. `CaptureCutoff.lastFrameIndexByChannel` is `Record<CaptureChannel, number | null>` in Task 6; Task 14's `markCutoff` fills `-1` for a channel with no frames yet (a number, valid) and `flush` treats `null`/`-1` alike — Task 11's `isFlushComplete` validates `lastSequenceByChannel`, not the cutoff. `FlushComplete.lastSequenceByChannel` uses `null` for "nothing submitted", produced in Task 14 and consumed by Task 10's `waitForSettled`, which skips `null` channels. `TranscriptionService.stop()` gains the optional `{ awaitChild }` parameter named in Task 11; Task 10's signature must include it. `ThreadIpc.appendAndBroadcast` (Task 11) is what Task 10's deps call. `runAsk`'s new `(request, deps, askId, signal)` signature (Task 12) is the only caller change in `ask.ipc.ts`; existing `ask-session.test.ts` cases must pass a dummy `askId` and an unaborted signal.

## Execution handoff

Plan complete and saved to `docs/superpowers/plans/2026-09-05-live-transcription-pipeline.md`. Two execution options:

1. **Subagent-Driven (recommended)** — a fresh subagent per task, review between tasks, fast iteration (`superpowers:subagent-driven-development`).
2. **Inline Execution** — execute tasks in this session with `superpowers:executing-plans`, batch execution with checkpoints.

Before either: create the feature branch/worktree (`superpowers:using-git-worktrees`), and confirm ADR-0012's acceptance — Tasks 0–6 can proceed on the branch regardless; Task 7 onward should not merge until it is accepted.
