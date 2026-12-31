# Live transcription pipeline — design

> **Superseded in its engine and process model (checked 2026-10-16). Do not read this as the
> current pipeline.** The Whisper path below (`whisper-server`, `whisper-server-transcription.ts`,
> `whisper-process.ts`, the Silero gate inside whisper-server) no longer exists in the code:
> ADR-0025 removed Whisper and retired ADR-0016, ADR-0017's two engines collapsed to Parakeet via
> sherpa (`apps/desktop/src/main/transcription/sherpa-process.ts`, `sherpa-transcription.ts`),
> ADR-0024 bundles the engine in the app, ADR-0023 gives it its own confidence gate, and
> ADR-0035 / ADR-0036 / ADR-0037 now own health, engine supervision inside a session run and lost
> audio as a transcript gap. The audio-to-`ME`/`THEM` bubble flow and the queue and settle ideas
> survive in changed form. Current description:
> `apps/documentation/src/content/docs/desktop/transcription-pipeline.mdx` (and the app-flow pages
> under `desktop/flow/`).

> **Status: proposed design, review round 1 applied** (2026-09-04). This is
> the piece neither `2026-09-04-local-models-research.md` (runtime
> investigation) nor `2026-09-04-guided-transcription-setup-roadmap.md`
> (setup form) covers: the path from captured audio to `ME`/`THEM` bubbles.
> It is Plan 1 of the four proposed in the research document. **Implemented
> on branch `feat/phase-11-live-transcription-pipeline` (2026-09-06); what
> was built, what was measured and what was not demonstrated are in
> the [archived "Phase 11 — Plan 1: live transcription pipeline"
> entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-11--plan-1-live-transcription-pipeline).**
>
> **Reviewer answers recorded (round 1):** engine per session — yes; one
> Start/Close — yes, with the test card unable to stop or duplicate capture
> during a session; VAD in the renderer — yes for v1, to be tested with a
> minimized window, tab navigation and stereo system audio; own-built
> binaries — yes as the local development path, with user-facing
> distribution and verification explicitly a later stage (ADR-0012 says so;
> accepted 2026-09-05); TanStack in the transcription path — only if it preserves Whisper's
> data without overloading `confidence`. Verified against the installed
> package: it cannot, so v1 uses a direct call behind our port (see §3).
>
> **O1 is closed — ADR-0012, accepted 2026-09-05:** runtime binaries built
> by us from pinned upstream tags via a repository script, placed in a fixed
> folder the app reads, for local development. Distribution to other users
> (hosting, download, checksum verification, signing) is a separate, later
> stage that the ADR names explicitly. The _runtime locator_ section is the
> one place that decision touches.
>
> **Measured, 2026-09-06.** The three estimates this document carried —
> engine startup, resident memory (§7) and the latency examples (§10) — have
> been replaced below with figures from the benchmark harness
> (`apps/desktop/scripts/bench-stt.ts`) and from the manual session, both
> recorded in full in the [archived "Phase 11 — Plan 1: live
> transcription pipeline" entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-11--plan-1-live-transcription-pipeline). Every accuracy and latency figure was
> measured on **speech synthesised with macOS `say` on one Apple M4 Pro**,
> never on human recordings; the conditions travel with each number below and
> must travel with it anywhere else it is quoted. Word error rate on the live
> segmented path was never measured at all.

## Problem

`apps/desktop` renders a live thread (`ThreadView`, `speech-bubble.tsx`) and
captures both audio channels with honest meters, but **nothing produces a
`speech` event**. Captured audio terminates in an `AnalyserNode` used only for
the level meter (`use-capture.ts`); `packages/overlay-core`'s VAD, echo filter
and hallucination filter are built and tested but have no caller. A session
today is an empty thread with two moving meters.

Constraints verified in this repository and in the pinned upstream sources:

- **The capture engine dies on tab switch.** `useCapture` is mounted by
  `CapturePanel`, inside `ShellPage`, which `app.tsx` unmounts whenever the
  user opens Profiles, History or Settings. `useCapture`'s unmount effect
  stops every stream. This is the exact failure
  `general-knowledge/desktop/media-pipeline.md` records under "El engine ya
  no vive en la página".
- **`whisper-server` v1.9.2** (the tag this design pins) handles one
  request at a time (prior-app audit finding B2); expects 16 kHz mono 16-bit
  audio unless started with a conversion flag; defaults `language` to
  `"en"` and only detects the language when sent `auto`; exposes
  `GET /health` returning `200 {"status":"ok"}` when ready and
  `503 {"status":"loading model"}` otherwise; and returns `no_speech_prob`
  per segment in `verbose_json`.
- **Event consumers disagree about ordering.** `projectThread` and
  `renderTranscriptMarkdown` sort by `t`; `buildDigestTranscript`
  (`digest.ts`) and `ask-session.ts`'s transcript builder do not.
  `session-context.ts` documents `t` as "expected non-decreasing", which a
  late-arriving transcription cannot honour once screenshots and asks are
  appended immediately.
- **`projectThread` merges same-speaker fragments only when
  `event.t − lastSpeech.endedAt ≤ 8 s`, and sets `endedAt = event.t`** —
  speech events carry no duration, so two consecutive max-length cuts
  (12 s apart by construction) never merge.
- **The app has no single-instance lock**, so orphan-process cleanup cannot
  assume any `whisper-server` it finds is its own.

## Goal

A person starts a session, speaks, plays a meeting in another app, and sees
`ME` and `THEM` bubbles appear in the thread within a latency the benchmark
in §11 establishes, using local Whisper only, with the process started and
stopped by the app. The same pipeline, driven by fixture audio, is the
benchmark harness the setup roadmap requires before any model label is
written.

## Non-goals

- Model catalog, in-app download with SHA-256/resume, preparation state
  machine — **Plan 2**. This plan hardcodes one model at one fixed path.
- The guided setup form and its copy — **Plan 3**.
- Local LLM reasoning (`llama-server`) — **Plan 4**. Starting local Whisper
  must never start a local LLM (D14; Phase 11 exit criterion).
- Gemini Live transcription, diarisation, per-session model override.
- **Translation** — Phase 12. §10 records why it is a separate stage with
  its own latency, not a flag on transcription.
- Provisional ("live caption") text that is later corrected — a possible
  later improvement §10 names, not v1 behaviour.
- Persisting audio that has been captured but not yet transcribed
  (`07-backlog.md`'s first open item). §7 states the exact loss on close.
- Windows/Linux runtime builds. The setup script targets macOS arm64; its
  layout leaves room for other platforms without redesign.

## Architecture

```text
renderer (Chromium)                                    main (Node)
─────────────────────────────────────────────          ────────────────────────────────────────────
mic MediaStream ──┐                                     transcription-service
system MediaStream┤  AudioContext @ 16 kHz               ├─ validate (session id, run id, size, format)
                  │   ├─ AnalyserNode  → level meters     ├─ FIFO queue (bounded)
                  │   └─ AudioWorklet "pcm-tap"           ├─ wav.ts (pure)         → 16-bit WAV bytes
                  │        downmix → 20 ms Float32 frames ├─ TranscriptionPort     → whisper-server-transcription (fetch)
                  ▼                                      │                              POST /inference, language=auto
   capture-engine.ts (module singleton, outside React)   ├─ filterHallucination (D25)
     ├─ createVadChannel("mic")                          ├─ detectEcho / flagEcho (D23, mic only)
     └─ createVadChannel("system")                       ├─ re-validate session id before append
            │ completed VadSegment                       └─ SpeechEvent → eventLog.append → thread:event-appended
            ▼                                                                                  │
   window.api.transcription.submitSegment(...)  ──IPC──▶                        ThreadView renders ME / THEM
                                                        whisper-process.ts: spawn · GET /health until ready · SIGTERM on close/quit
                                                        runtime-locator.ts: fixed paths under userData (Plan 2 swaps this)
```

### Where each piece lives

| Piece                                        | Location                                                                              | Pure?  | Why there                                                         |
| -------------------------------------------- | ------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------- |
| PCM tap worklet                              | `apps/desktop/src/renderer/src/features/capture/pcm-tap.worklet.ts`                   | n/a    | Audio only exists in the renderer.                                |
| Capture engine (streams, VAD, submit, flush) | `apps/desktop/src/renderer/src/features/capture/capture-engine.ts`                    | no     | Must outlive any page; see §9.                                    |
| VAD                                          | `packages/overlay-core/src/vad.ts` (exists)                                           | yes    | Runs in the renderer, unchanged.                                  |
| WAV encoder                                  | `packages/overlay-core/src/wav.ts` (new)                                              | yes    | 44-byte header + PCM; trivially unit-tested.                      |
| Transcription port                           | `packages/overlay-core/src/transcription-port.ts` (new)                               | yes    | Product-owned seam, mirrors `provider-port.ts`.                   |
| Speech-event assembly                        | `packages/overlay-core/src/speech-from-transcription.ts` (new)                        | yes    | Filters + echo + speaker label + timing in one testable function. |
| Whisper port implementation                  | `apps/desktop/src/main/transcription/whisper-server-transcription.ts`                 | no     | Direct `fetch` to `/inference`; ~60 lines.                        |
| Process lifecycle                            | `apps/desktop/src/main/transcription/whisper-process.ts`                              | no     | spawn / `/health` readiness / shutdown / orphan cleanup.          |
| Runtime locator                              | `apps/desktop/src/main/transcription/runtime-locator.ts`                              | mostly | The one function Plan 2 replaces.                                 |
| Orchestrator                                 | `apps/desktop/src/main/transcription/transcription-service.ts`                        | no     | Validation + queue + port + event log + broadcast.                |
| IPC surface                                  | `apps/desktop/src/main/ipc/transcription.ipc.ts`, `src/shared/types/transcription.ts` | —      | One `register*` in `bootstrap()`.                                 |

## Components

### 1. Renderer: audio to segments

**AudioContext at 16 kHz.** `new AudioContext({ sampleRate: 16000 })`.
Chromium resamples a `MediaStreamAudioSourceNode` to the context rate, so
both channels arrive at Whisper's native rate with no hand-written resampler
(the prior app's broken resampler, finding H7, is avoided by construction).
The existing level meter reads time-domain RMS and is unaffected.

**PCM tap worklet.** One `AudioWorkletNode` per channel. The processor
receives whatever channel count the source has — system audio is commonly
stereo, the microphone mono — and **downmixes to mono by averaging channels
before framing**, so the VAD and Whisper always see one channel. It
accumulates 128-sample render quanta into 320-sample frames (20 ms at
16 kHz, equal to `DEFAULT_VAD_CONFIG.frameDurationMs`) and posts each frame
to the main thread with the buffer transferred, not copied. The worklet
file is bundled by Vite (`?worker&url` import) and loaded with
`audioWorklet.addModule(url)` from the same origin — no change to the
renderer's `script-src 'self'` CSP, never a `blob:` URL.

**Background behaviour.** The worklet runs on the audio rendering thread,
which Chromium does not throttle for hidden or minimized windows; the
meter's `setInterval` may be throttled when hidden, which only affects a
cosmetic reading. Both claims are exercised by the spike, not assumed.

**VAD.** `createVadChannel("mic")` and `createVadChannel("system")` from
`overlay-core/vad`, one per channel, fed every frame. On a completed
segment the engine concatenates `segment.frames`, converts to 16-bit PCM
(`overlay-core/audio-math` gains `floatTo16BitPcm`), and submits.

**Flush.** `captureEngine.flush(cutoff)` closes audio through an explicit
sample-position boundary on each channel. Ask records that boundary when
activated; delivery of the flush command must not move it forward. Audio after
the cutoff continues in a new segment. An acknowledgment reports the final
submitted sequence per channel, including channels with no audio (§7).

**Why VAD in the renderer, not main.** The audio is already there;
`overlay-core` is pure and runs in either process; and only _closed_
segments cross IPC (at most 12 s × 16 kHz × 2 bytes = 384 KB, a few per
minute) rather than a continuous 64 KB/s stream. Streaming raw PCM to main
and running VAD there is viable and not chosen for v1: it moves
audio-shaped work into the process that owns the event log and provider
calls, for no functional gain.

### 2. IPC contract

New file `src/shared/types/transcription.ts`, new `IPC_CHANNELS` entries,
new `window.api.transcription` namespace in the preload (same `DesktopApi`
pattern as every other subsystem).

```ts
export interface SubmittedSegment {
  /** The session this audio belongs to — validated on receipt and again before append. */
  sessionId: string;
  /** The engine run that was current when capture started; a stale run's segments are refused. */
  engineRunId: string;
  channel: "mic" | "system";
  /** Monotonic segment sequence within this run and channel. */
  sequence: number;
  /** Audio sample positions in the run; end is exclusive. */
  startSample: number;
  endSample: number;
  /** Audio-start epoch time derived from the capture clock, including pre-roll. */
  startedAt: number;
  /** Audio-end epoch time; excludes silence trimmed by VAD. Not detection time. */
  closedAt: number;
  /** When the engine emitted the segment, after any silence-confirmation wait. */
  emittedAt: number;
  endReason: "silence" | "max-length" | "flush";
  sampleRate: 16000;
  /** Little-endian 16-bit mono PCM. Structured clone carries it as-is. */
  pcm16: Uint8Array;
}

export type TranscriptionEngineStatus = "stopped" | "preparing" | "ready" | "error";

export interface TranscriptionEngineState {
  status: TranscriptionEngineStatus;
  /** Changes on every engine start; stamped into segments and compared on receipt. */
  engineRunId: string | null;
  /** Hardcoded "large-v3-turbo" in this plan; Plan 2 makes it a selection. */
  modelId: string;
  /** Human-readable cause on `error`, or a non-fatal notice otherwise. */
  detail: string | null;
  /** Segments accepted and not yet transcribed, excluding the one in flight. */
  queueDepth: number;
  inFlight: boolean;
  /** Capture-owner reports; open audio is not included in queueDepth. */
  speakingChannels: Array<"mic" | "system">;
  /** Segments dropped since the engine started (overflow or transcription failure). */
  droppedCount: number;
}
```

**Validation on receipt** (`transcription-service.ts`, before queuing) —
each rejection returns `{ accepted: false, reason }` and increments
`droppedCount`:

- `sessionId` equals `sessionManager.getCurrentSessionId()` and
  `engineRunId` equals the current run;
- `sampleRate === 16000`; `pcm16.byteLength` is positive and even;
- channel is recognized; sequence and sample indices are valid non-negative
  integers; timestamps are finite; duplicate run/channel/sequence submissions
  are refused without creating duplicate work;
- `endSample - startSample === pcm16.byteLength / 2`;
- `pcm16.byteLength ≤ (maxSegmentSeconds + 1) × 16000 × 2` — one second of
  tolerance over the VAD's own cap, plus pre-roll;
- `closedAt − startedAt` equals the duration implied by samples, within a
  documented timestamp-rounding tolerance of one sample; the silence hangover
  belongs to `emittedAt`, never the audio duration;
- `startedAt ≤ closedAt`.

| Channel                        | Direction                     | Payload                                                                                                                        |
| ------------------------------ | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `transcription:submit-segment` | renderer → main, `invoke`     | `SubmittedSegment` → `{ accepted: boolean; reason?: string }`                                                                  |
| `transcription:get-state`      | renderer → main, `invoke`     | → `TranscriptionEngineState`                                                                                                   |
| `transcription:state-changed`  | main → all windows, broadcast | `TranscriptionEngineState`                                                                                                     |
| `transcription:flush-request`  | main → capture owner          | `{ requestId, sessionId, engineRunId, cutoff }` — fixed audio boundary for Ask; not sent to every window                       |
| `transcription:flush-complete` | capture owner → main          | `{ requestId, sessionId, engineRunId, lastSequenceByChannel }` — after submission acknowledgments, including the no-audio case |
| `transcription:capture-state`  | capture owner → main          | `{ sessionId, engineRunId, speakingChannels, captureErrors }` — open audio and actual capture health                           |

Speech events reach the renderer through the **existing**
`thread:event-appended` broadcast. No new channel carries text.

### 3. Main: transcription port — direct call, TanStack deferred

`packages/overlay-core/src/transcription-port.ts` — product-owned, no SDK
types, exactly as `provider-port.ts` shields the app from TanStack's
event shapes:

```ts
export interface TranscriptionSegmentResult {
  text: string;
  /** Whisper's own probability that the segment is not speech — D25's filter input. Never a transcription-accuracy score. */
  noSpeechProb: number | undefined;
}
export interface TranscriptionResponse {
  text: string;
  segments: TranscriptionSegmentResult[];
  language: string | undefined;
}
export interface TranscriptionPort {
  transcribe(wavBytes: Uint8Array, signal?: AbortSignal): Promise<TranscriptionResponse>;
}
```

`createWhisperServerTranscription(baseUrl)` implements the port with a
direct `fetch`: multipart form data to `{baseUrl}/inference` with `file`
(the WAV), `response_format=verbose_json`, `temperature=0`, and
**`language=auto`, sent explicitly** — omitting the field would transcribe
everything as English (the server's default), which is not what the
existing decisions chose. This keeps D4/D21's multilingual default and D25's
autodetection, and records them as an explicit request rather than an
assumption. It is a _revision of D25's note_, which listed "pin the session
language" as considered-and-not-done: pinning is still not done in this
plan; Plan 3 sends the user's chosen language only when they chose one.

**Why not TanStack's transcription activity here.** Verified against the
installed `@tanstack/ai@0.53.0`: `generateTranscription()` returns the
fixed `TranscriptionResult` shape, which has no provider-metadata slot, and
its per-segment `confidence` means transcription confidence, not "this is
speech". Carrying `no_speech_prob` through it would require either
overloading `confidence` with a different meaning or an untyped cast — the
reviewer rejected the first and the second defeats the point. TanStack
stays where it fits: reasoning (`chat()`, already shipped) and Plan 4's
local LLM adapter. This decision reopens if `TranscriptionResult` gains a
provider-metadata field, or when a second transcription backend exists and
the shared activity earns its layer.

### 4. Main: process lifecycle

`whisper-process.ts` owns exactly one child per engine run:

- **Spawn:** `whisper-server -m <model> --host 127.0.0.1 --port <port> -t 4`.
  No conversion flag — the app always sends 16 kHz mono 16-bit WAV. A free
  port is obtained by binding a throwaway `net` server to port 0, reading
  the assigned port, closing it, and passing it on; `EADDRINUSE` on spawn
  retries once with a new port. Each run gets a fresh `engineRunId`.
- **Readiness:** poll `GET /health` every 250 ms while the child is alive;
  `200` means ready, `503` means still loading. Give up after 60 s or on
  child exit: kill, report `error` with the last lines of stderr. The
  health route is used rather than "port accepts connections" because the
  server can also be in a loading state after it is listening (it exposes
  `/load` for model swaps).
- **Shutdown:** `SIGTERM`, then `SIGKILL` if still alive after 3 s. Called
  on session close and on app quit.
- **App quit is coordinated, not hoped for.** `app.on("will-quit")` calls
  `event.preventDefault()` the first time, kills the child, awaits its exit
  with the same 3 s bound, then calls `app.quit()` again under a guard
  flag. An asynchronous handler alone does not make Electron wait; the
  preventDefault-then-requit pattern does.
- **Orphan cleanup with identity, not just a PID.** On spawn, a record file
  at `<userData>/runtimes/whisper-server.json` stores
  `{ pid, port, binaryPath, engineRunId, spawnedAt, ownerPid, ownerStartTime, childStartTime }`, removed on clean
  exit. On the next engine start, a leftover record is acted on only if
  **all** of: a process with that PID exists, its executable path equals
  `binaryPath`, its operating-system start identity matches `childStartTime`,
  and the recorded owner is no longer alive with that start identity. Validate
  the listening port when present; a child may still be loading before binding.
  Unknown identity is not permission to kill: retain a diagnostic for manual
  resolution. Delete a record only if it still belongs to the run being cleaned
  up, so old cleanup cannot remove a new run's record.
- **Single instance:** acquire `app.requestSingleInstanceLock()` before creating
  windows, capture or runtime children. Quit a duplicate immediately; handle
  `second-instance` consistently with existing window visibility behavior without
  restarting a session. Development/test instances requiring parallel operation
  use isolated data directories. Verify that a second launch creates no extra
  capture or Whisper process. This is a lifecycle task, not a one-line change;
  it complements rather than replaces crash recovery.

### 5. Main: runtime locator (the Plan 2 seam)

```ts
export type RuntimeResolution =
  | { ok: true; binaryPath: string; modelPath: string; modelId: string }
  | {
      ok: false;
      missing: Array<{ what: "binary" | "model"; expectedPath: string }>;
      instructions: string;
    };
```

`resolveWhisperRuntime(userData, modelId)` — fixed paths in this plan,
under Electron's `userData` (`~/Library/Application Support/desktop` in
development), with the model file named by the whisper.cpp convention:

- binary: `runtimes/whisper-server/v1.9.2/whisper-server`
- model: `models/whisper/ggml-<modelId>.bin`

The app calls it with the hardcoded `"large-v3-turbo"`; the benchmark
script calls it with whatever id it was given, which is how `small.en` gets
measured without any catalog existing yet. `instructions` is the exact
command the setup script section below defines. Plan 2 replaces this
function's body with catalog resolution and download; its signature and
return type are designed so nothing downstream changes.

### 6. Main: orchestrator

`transcription-service.ts` composes the pieces and is the only thing
`transcription.ipc.ts` and `bootstrap()` talk to.

- **Queue.** FIFO, one in-flight request at a time (B2). Bounded at 20
  pending segments; on overflow the oldest is dropped, `droppedCount`
  increments, and `detail` reads "Transcription is falling behind" until
  the queue drains. Overflow only happens if the engine is slower than real
  time; the bound exists so memory cannot grow without limit on a
  misbehaving runtime.
- **Segments submitted while `preparing`** are validated and queued under
  the same bound, and processed once the engine is `ready`.
- **Per segment:** `encodeWav16(pcm16, 16000)` → `port.transcribe()` →
  `speechFromTranscription(...)` → **re-check `sessionId`, `engineRunId`,
  and whether that run still accepts results** → `eventLog.append(event)` → broadcast via
  `thread.ipc.ts`. A result whose session is no longer current is
  discarded and counted; a session closed between submit and append never
  receives a stray line.
- **`speechFromTranscription`** (pure, `overlay-core`): applies
  `filterHallucination` to each returned segment, joins the kept texts with
  a single space, returns `null` if nothing survives; otherwise builds
  `{ t: startedAt, durationMs: closedAt − startedAt, kind: "speech", speaker: channel === "mic" ? "me" : "them", text }`
  and, for `me` only, runs `detectEcho` against the `them` events of the
  last 15 s (`DEFAULT_ECHO_FILTER_CONFIG`) and `flagEcho` on a hit. The
  service keeps that window of recent `them` events in memory.
- **Time semantics, decided.** `SpeechEvent.t` is **when the person started
  speaking** (the VAD's confirmed onset, pre-roll included), and a new
  optional `durationMs` records how long the turn lasted. Both are audio
  time. The moment a line was _appended_ is not stored: it is an
  implementation detail with no reader. Consequences, each a concrete
  change in this plan:
  1. `SpeechEvent` gains `durationMs?: number` — additive, so every stored
     session and every existing test keeps parsing.
  2. `projectThread` sets `endedAt = event.t + (event.durationMs ?? 0)`.
     Two consecutive max-length cuts then have a gap near zero and merge
     into one turn; with 6 s cuts (§10) this is what keeps a monologue
     readable as one bubble.
  3. `session-context.ts`'s "expected non-decreasing" comment is replaced
     by "not guaranteed monotonic; consumers that care about order sort by
     `t`". `buildDigestTranscript` and `ask-session.ts`'s transcript builder
     gain that sort (one line each); `projectThread` and
     `renderTranscriptMarkdown` already do it.
- **Broadcast path.** `registerThreadIpc` gains a returned
  `appendAndBroadcast(event)` — the same code its screenshot path already
  runs — so `speech` and `screen` events reach the renderer through one
  function.

### 7. Session lifecycle integration

| Trigger                                  | Renderer                                                                                                              | Main                                                                                                                                                                                                                                                                                         |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start session (existing `session:start`) | Once the IPC resolves, `captureEngine.start()` immediately; the header reads "Preparing transcription…" until `ready` | `SessionManager.startSession()` creates the folder and **returns**; `transcriptionService.start()` runs in the background: locate → spawn → poll `/health` → broadcast `ready`. Nothing waits on Whisper.                                                                                    |
| Close session (existing `session:close`) | Stop capture and show the session as closed; background status is separate                                            | Immediately invalidate the run for submissions/results, abort the request and discard queued work; close the durable session and launch its existing digest path. Reap the owned child asynchronously. Do not await digest or process-exit grace time to release the live-session interface. |
| Ask (existing `ask:start`)               | Freeze a capture-clock cutoff at activation, flush through that cutoff, acknowledge submissions                       | Wait up to **3 s total** for the cutoff acknowledgment and all work through it to settle. Build an immutable answer-context snapshot containing only eligible committed events through that cutoff. See timeout behavior below.                                                              |
| App quit                                 | —                                                                                                                     | coordinated child shutdown (§4)                                                                                                                                                                                                                                                              |
| Runtime missing / start failure          | header shows the cause and the setup command                                                                          | `error` state; the session stays open, capture keeps running, meters stay honest, no text arrives; the user closes and retries after fixing the cause                                                                                                                                        |

**What closing loses, stated exactly.** Closing a session discards, in
this order of likelihood: the segment still open in each VAD channel (up to
`maxSegmentSeconds` of speech, plus pre-roll); the request in flight; and
every queued segment (up to 20). Nothing already appended is ever lost.
The header shows "N segments processing" for queue plus in-flight work and
separately "Speech in progress" for open audio in either channel. The latter
must remain visible when processing count is zero. Near Close, explain that
unfinished transcription will be discarded; never equate zero queued items with
all captured speech saved. Close does not silently add a drain step. Preserving
all pending speech on close would require a separately approved finalization flow.

**Ask cutoff and completeness.** Ask refers to conversation captured up to its
activation, not up to the later arrival of a flush message or model invocation.
Map that activation to the shared monotonic capture clock, splitting open audio
at the sample boundary (within one 20 ms frame). The renderer spike must prove
this mapping and retention of audio awaiting worklet delivery. Do not implement
the boundary as a late `Date.now()` in the flush handler. Route other Ask entry
points through the same capture-owner cutoff protocol. Keep sufficient bounded
recent audio to split an outstanding segment crossing the cutoff; do not include
post-cutoff words merely because its transcription arrived early. If a cutoff
cannot be recovered, report incomplete context instead of inventing precision.

Each flush reply identifies the last submitted sequence for both channels after
submission acknowledgments. It replies even when neither channel has open audio.
Wait for accepted work through those sequences, including in-flight work; later
speech never extends the barrier. Track failure/drop as settled-but-missing, not
as successfully transcribed. Apply the same cutoff to other context events and
freeze relevant question/profile inputs so the eventual payload is reproducible.
The normal context-size policy still applies: this is a temporal boundary, not
a promise that unlimited meeting history fits in a model request.

Three seconds is the provisional automatic preparation limit, not a mandatory
delay and not the language-model answer timeout. If complete earlier, proceed.
If the deadline expires or pre-cutoff work was lost, show "Recent speech is
still processing" or the actual missing-context reason before generating. Offer
"Keep waiting" for pending work, "Answer with available context", and cancel;
do not silently answer as though all requested context were present. Any renewed
wait keeps the original cutoff. Session close cancels preparation. Once generation
starts, later transcripts cannot silently revise its input or answer.

**Background completion.** Show separate states such as "Releasing transcription
engine", "Generating summary", "Summary ready", and "Summary failed" tied to
the closed session. The summary uses that session's committed transcript, not
video, provisional audio, or events from a newly opened session. Permit another
session while the prior digest runs. Old process cleanup is bound to its child
handle/run and must never terminate the new session's child. If brief overlapping
model residency exceeds the resource budget, serialize engine preparation and
show "Preparing transcription" rather than claiming it is ready. A future local
digest engine may likewise need scheduling with live transcription.

The engine starts **per session, not at app launch**. Measured on 2026-09-06,
`large-v3-turbo` on one Apple M4 Pro (macOS, Metal, whisper-server v1.9.2,
4 threads) — see the [archived "Phase 11 — Plan 1" entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#the-manual-session):

- **Startup: ~8 s cold, 0.8–1.3 s warm.** In the manual session the status
  line went from "Preparing transcription…" to "Listening" **8.6 s** after
  Start, on a launch with the 1.6 GB model cold on disk — matching the 8 s
  measured separately by polling `/health` directly. The benchmark's
  back-to-back runs, with the model already in the OS page cache, reached
  `/health` in **0.76–1.28 s** (`small.en`: 0.26–0.52 s). So the 1–2 s
  estimate held for a warm start and was roughly 4× optimistic for a cold
  one — which is exactly why the header has to make the startup visible.
- **Resident memory: 1.63–1.70 GB, not 2–3 GB** (`large-v3-turbo`, `ps -o
  rss=` on the child; `small.en` 0.58–0.67 GB). This is the child alone; the
  Electron processes are on top of it.

The header makes the startup visible so it never looks frozen.

### 8. Renderer UI (deliberately minimal)

- `LiveThreadPanel` gains one status line fed by `transcription:state-changed`:
  "Preparing transcription…", "Listening", "N pending", or the error text
  with the setup command. i18n keys in `en`/`es`.
- `speech-bubble.tsx` is unchanged — it already renders `me`/`them` with
  the echo notice.
- Settings: the transcription `<select>`'s "Local Whisper (not built yet)"
  label drops its parenthetical; "Gemini Live (not built yet)" keeps it.
- `CapturePanel` keeps its standalone Start/Stop for testing meters without
  a session. **While a session is active its controls are `inert` and it
  reads "managed by the session"** — it cannot stop the session's capture
  or start a second one.

### 9. Targeted improvement: the capture engine leaves React

`useCapture`'s stream/analyser/meter logic moves into
`capture-engine.ts`, a module singleton exposing `start()`, `stop()`,
`flush()`, `getSnapshot()` and `subscribe()`. `useCapture` becomes a thin
`useSyncExternalStore` binding with the same return shape, so
`CapturePanel` and its tests keep working. The `AudioWorkletNode`s and VAD
channels live in the engine. This is the store pattern
`media-pipeline.md` documents (`recorder-store.ts`), adopted for the same
reason: the engine must survive page unmounts. It is in scope because the
pipeline cannot be built on a hook that stops capture when the user opens
Settings mid-meeting.

### 10. Latency model and segmentation tuning

Transcription latency after a person stops talking is the sum of: the
VAD's silence hangover, the wait for the queue, the model's own time, and
rendering. Latency from the _first_ word additionally includes everything
the person kept saying before a cut. With the shipped VAD constants
(`vad.ts`: 20 ms frames, 40 ms onset confirmation, 560 ms silence to close,
12 s maximum), the shape is:

The 0.5 s model call this table originally assumed has been **measured**
(2026-09-06, [archived "Phase 11 — Plan 1" entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#measured-the-benchmark)): on synthesised speech
paced at 1× wall clock through the real service on one Apple M4 Pro, the wall
time from the VAD closing a segment to the event being appended was a median
of **1.60 s** (p95 2.10 s) for `large-v3-turbo` and **0.29 s** (p95 0.36 s)
for `small.en`, at the default 560 ms × 12 s setting. The rows below use those
medians instead of the 0.5 s guess. They exclude nothing else: the queue never
went deeper than 2 of 20 in any of the 18 sweep cells, so "an empty queue" is
the ordinary case rather than an assumption.

| What the person does                            | When audio is sent  | Text appears, `large-v3-turbo` (measured 1.60 s median) | Text appears, `small.en` (measured 0.29 s median) |
| ----------------------------------------------- | ------------------- | ------------------------------------------------------- | ------------------------------------------------- |
| Three words in 1 s, then a pause                | at 1.56 s           | ≈ 3.2 s after starting, ≈ 2.2 s after stopping          | ≈ 1.9 s after starting, ≈ 0.9 s after stopping    |
| Four sentences over 10 s with only short pauses | at 10.56 s          | ≈ 12.2 s — nothing visible until then                   | ≈ 10.9 s — nothing visible until then             |
| Talks 20 s without stopping                     | first cut near 12 s | first block ≈ 13.6 s, while still talking               | first block ≈ 12.3 s, while still talking         |

The 560 ms hangover is reasonable; waiting up to 12 s for anything to appear
during a monologue is the part that can feel slow. They are two different
knobs and the benchmark swept both — the results are in the [archived progress entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#measured-the-benchmark),
and the short version is that **maximum segment length, not silence-to-close,
is the knob that moves latency, and it moves the p95 upward when segments get
shorter** (`large-v3-turbo` p95 3.02 s at a 4 s cap versus 2.12 s at 12 s):

| Sweep                  | Values                 |
| ---------------------- | ---------------------- |
| Silence to close       | 350 ms, 560 ms, 750 ms |
| Maximum segment length | 4 s, 6 s, 12 s         |

**Working hypothesis: 560 ms and 6 s.** It keeps the current tolerance to
thinking pauses and halves the worst-case wait during a monologue. It is
not adopted until the benchmark compares errors at the cut points, because
shorter cuts split context Whisper would otherwise use. These stay internal
constants, never user settings.

Provisional text that is revised as more audio arrives ("live captions")
is a different behaviour — retaining audio, emitting hypotheses, replacing
them — not a smaller hangover. It is a possible later improvement if
confirmed segments still feel slow after tuning.

**Translation is a separate stage (Phase 12).** Transcription turns English
audio into English text; translation turns that into another language and
needs more context than a fragment gives: "The proposal that we discussed
yesterday…" cannot be rendered correctly until "…was rejected" arrives, and
some target languages reorder what was already shown. The original
`speech.text` is always retained (Phase 12's own rule); translation is a
later pass over completed turns, never a flag on the transcription request.

## Setup script (owner-only, until Plan 2)

`scripts/setup-local-runtimes.sh` (macOS arm64):

1. Clones `ggml-org/whisper.cpp` at tag `v1.9.2` into a temp directory and
   builds with `cmake -B build -DWHISPER_BUILD_SERVER=ON -DBUILD_SHARED_LIBS=OFF`;
   Metal is on by default on Apple Silicon. Copies `build/bin/whisper-server`
   to `<userData>/runtimes/whisper-server/v1.9.2/`.
2. Places `ggml-<modelId>.bin` at `<userData>/models/whisper/` for each
   requested model id (default `large-v3-turbo`; `--model small.en` adds the
   benchmark's second candidate): with `--from-old-config`, copies a file
   already on this machine from the prior app's config directory (a
   third-party MIT artifact, not prior-app code); otherwise downloads it
   from `https://huggingface.co/ggerganov/whisper.cpp/resolve/<pinned-revision>/ggml-<modelId>.bin`
   with `curl -C -` so an interrupted transfer resumes.
3. Verifies each model's SHA-256 against the value pinned in the script per
   model id, taken from the Hugging Face LFS metadata for that exact file at
   implementation time, and refuses to leave a mismatching file in place.
4. Prints the two resolved paths — the same two strings the runtime
   locator's `instructions` names.

The script structure is `<runtime>/<version>/<binary>` so Plan 4 adds
`llama-server` as a second entry, and Plan 2's in-app downloader targets the
same layout. Provenance ledger rows: whisper.cpp (MIT, built from source at a
pinned tag) and the model file (MIT, `ggerganov/whisper.cpp` on Hugging Face).

## Benchmark harness

`apps/desktop/scripts/bench-stt.ts`, reusing the locator, the process module
and the port implementation — never a second code path. Three modes, each
answering a different question:

| Mode         | Question                                         | Method                                                                                                                                                                                                                                         |
| ------------ | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `throughput` | How fast does this model transcribe?             | Whole file, one request; wall time and real-time ratio.                                                                                                                                                                                        |
| `realtime`   | Does the app keep up without accumulating delay? | Two fixture files (one per channel) fed through `chunkIntoFrames` + a VAD channel each, **paced at 1× wall-clock**, through the service with a fake event log; per-segment close-to-event latency, queue depth over time, peak `droppedCount`. |
| `accuracy`   | Which model gets the words right?                | Word error rate (a small pure function in `overlay-core`) against a reference transcript per fixture, plus a hand-counted table of meaning-changing errors: names, numbers, negations, conditions, technical terms.                            |

Each run records the child's resident memory (`ps -o rss=`) before, during
and after, cold start and warm operation separately, and the VAD constants
in effect, so the §10 sweep is a matrix of `realtime` runs. Fixtures and
their reference transcripts are the owner's own recordings under a
gitignored `apps/desktop/bench-fixtures/`; the numbers, not the audio, go
into the PR body.

**What the script does not prove.** It never exercises the real
`getUserMedia` streams, the AudioWorklet, or the IPC boundary. The in-app
end-to-end test and the manual session in §"Testing" remain required; the
script is for comparing models and constants under repeatable conditions.

## Error handling

| Failure                                       | Behaviour                                                                                                                              |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Binary or model missing                       | `error` state with the exact expected paths and the setup command. Capture still runs.                                                 |
| Spawn fails / readiness timeout / child exits | `error` with stderr tail; child killed if alive; record file removed.                                                                  |
| Segment fails validation                      | refused with a reason; `droppedCount` increments; capture continues.                                                                   |
| HTTP error or malformed JSON for one segment  | segment dropped, `droppedCount` increments, `detail` set; after 3 consecutive failures the engine goes to `error` and stops accepting. |
| Queue overflow                                | oldest segment dropped, `detail` explains; never blocks capture.                                                                       |
| Close while a request is in flight            | request aborted via `AbortSignal`; no partial text is ever appended.                                                                   |
| Result arrives after its session closed       | discarded and counted; never appended to the next session.                                                                             |
| Nothing survives the hallucination filter     | no event; silently correct, not an error.                                                                                              |

No path fabricates text, and no path leaves the child process running past
session close or app quit.

## Testing

- **`overlay-core` (pure):** `wav.test.ts` asserts the exact 44-byte header
  for known inputs; `speech-from-transcription.test.ts` covers speaker
  labelling per channel, `t`/`durationMs` from `startedAt`/`closedAt`,
  hallucination drops, echo flagging with a `them` turn inside/outside the
  15 s window, and the empty result; `thread-view.test.ts` gains the
  "two max-length cuts merge into one turn" case and the "no `durationMs`"
  backward-compatibility case; `digest.test.ts` and the ask transcript
  builder gain an out-of-order-input case; `audio-math`'s conversion is
  tested against clipping and sign; the word-error-rate helper has its own
  tests.
- **Main:** `whisper-server-transcription.test.ts` against a local `http`
  server returning scripted `verbose_json`, asserting `language=auto` is
  sent and `no_speech_prob` survives (the same "fake at the network
  boundary" discipline `gemini-text-adapter.test.ts` uses);
  `whisper-process.test.ts` with a fake executable (a small Node script
  serving `/health` as 503 then 200 on the given port) proving readiness
  polling, timeout, SIGTERM/SIGKILL, and orphan cleanup that refuses to
  kill a process whose path or port does not match;
  `transcription-service.test.ts` with a fake port proving validation
  rules, FIFO order, the queue bound, before-ready queuing, echo window
  bookkeeping, abort-on-close, the stale-session discard, and the Ask
  drain wait with its timeout.
- **Renderer:** `capture-engine.test.ts` feeds synthetic frames through the
  engine with a fake worklet port and asserts segments are submitted with
  the right channel, `startedAt`/`closedAt`, stereo input downmixed, and
  that `flush()` closes an open segment; the `useCapture` binding keeps
  its existing tests green.
- **End to end (Playwright, real built app):** a replay mode gated on an env
  var feeds a fixture WAV into the capture engine instead of a microphone
  and asserts a `speech` bubble with the expected text appears; a second
  case minimizes the window and switches tabs mid-replay and asserts
  bubbles keep arriving. Skips with a diagnostic when the runtime is not
  installed.
- **Manual, recorded in the PR body:** a real session with a meeting
  playing → `THEM`; own voice → `ME`; open Settings mid-session → capture
  continues; press Ask mid-sentence → the sentence so far is in the payload;
  close → `whisper-server` gone from `ps`; quit mid-session → same.

## Exit criteria for this plan

1. `ME` and `THEM` bubbles appear from real audio in a real session,
   labelled by channel, with echo flagged when headphones are off.
2. Opening another tab or minimizing mid-session does not stop capture or
   transcription.
3. Closing the session or quitting the app leaves no `whisper-server`
   process alive; the pending count was visible before closing.
4. A segment from a closed session never lands in a later one (unit-proven).
5. The benchmark produces throughput, paced real-time latency and queue
   behaviour, word error rate with a meaning-changing-error table, and
   resident memory for `large-v3-turbo` and `small.en`, plus the §10 sweep,
   recorded in the PR body.
6. `bun run verify` and the existing Playwright suites stay green.

## Review refinements: implementation defaults

1. Ask uses a fixed activation cutoff and a provisional 3-second automatic
   preparation limit as specified in §7. Subsequent speech is excluded from that
   request. On incomplete context, the user can keep waiting or explicitly use
   available context. The benchmark tunes the limit, not the cutoff semantics.
2. Include single-instance lifecycle and verification in this plan (§4).
3. Audio timestamps derive from sample positions; emission time records detector
   delay separately. For example, 1 second of audio followed by 560 ms silence
   remains 1 second of audio, and must pass validation.
4. Closing releases the live-session interaction; process cleanup and the
   transcript-based summary expose independent background status (§7).
5. Open speech is visible separately from queued transcription. Provisional
   subtitles remain in the post-release roadmap.

The design direction was approved by the product owner on 2026-09-05, and
ADR-0012 was accepted the same day, closing O1. Implementation follows
`docs/superpowers/plans/2026-09-05-live-transcription-pipeline.md`.

### Additional acceptance cases from this review

- Ask during continuous speech has a finite cutoff; later words from either
  channel are excluded even if they finish transcription before payload creation.
- Empty flush, delayed acknowledgment, missing work and a three-second timeout
  produce explicit outcomes; no indefinite queue-drain wait occurs.
- A one-second utterance with a 560 ms detection delay passes sample-duration
  validation, including pre-roll and flushed fragments.
- Zero queued segments with an open utterance still shows "Speech in progress".
- Close A, start B while A's digest and child cleanup run: A cannot append to B,
  delete B's runtime record, or stop B's process.
- Launch twice: only one capture owner and runtime are created. Crash recovery
  refuses uncertain process identity and handles a child still loading its model.
- The installed runtime is launched from outside its source/build directory to
  verify that required libraries and Metal resources were packaged correctly.

## Delivery order (input to the implementation plan)

1. Spike: in the built app, under the current CSP, load an `AudioWorklet`
   from a Vite-bundled asset; confirm a 16 kHz `AudioContext` accepts a
   `getUserMedia` stream and a stereo desktop stream, delivers 320-sample
   mono frames, and keeps delivering with the window minimized and after a
   tab switch. Throwaway; it answers every untested renderer assumption.
2. `overlay-core`: `durationMs` on `SpeechEvent` and the `endedAt` change
   in `thread-view`; sorts in `digest.ts` and the ask transcript builder;
   `wav.ts`, `transcription-port.ts`, `speech-from-transcription.ts`,
   `audio-math` conversion, word-error-rate helper — tests first.
3. Main: locator → process (with `/health`, coordinated quit, orphan
   identity) → port implementation → service (validation, queue, session
   re-check, Ask drain), each with its tests, then `transcription.ipc.ts`
   and the preload namespace.
4. Renderer: `capture-engine.ts` extraction with `useCapture` as the
   binding; worklet with downmix; VAD wiring; submit; flush.
5. Session integration: start/close/Ask hooks in both processes; header
   status with pending count; inert Capture card during a session; i18n.
6. Setup script and provenance ledger rows.
7. Benchmark script (three modes, sweep) and the replay-mode e2e tests.
8. Docs: the PR body, with the measured numbers replacing every
   estimate in this document, `docs/execution-plan.md` checkboxes, ADR-0012
   if not already landed.
