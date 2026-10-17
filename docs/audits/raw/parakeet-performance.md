# Parakeet performance and runtime audit (raw)

Branch `feat/home-v2-design`, audited 2026-10-17. Scope: performance, latency, CPU/memory, lifecycle, distribution of the Parakeet TDT 0.6B v3 int8 path. Accuracy, noise, VAD tuning and hallucination filtering belong to the sibling audit (`parakeet-accuracy.md`) and are not covered.

## Measurement notes (read first)

Where a finding says MEASURED, I launched the bundled `apps/desktop/engines/sherpa-onnx/bin/sherpa-onnx-offline-websocket-server` by hand (not the app), on this machine (Apple M5, 4 performance + 6 efficiency cores, 24 GB, macOS 25.6), against the installed model in `~/Library/Application Support/desktop/models/parakeet/parakeet-tdt-0.6b-v3-int8`, with a WebSocket client that speaks the same wire format as `sherpa-transcription.ts`. Fixture: one 10.9 s utterance synthesised with macOS `say` (so it is synthetic speech, not a call recording), plus its first 3 s. One server start per configuration, 6 decodes per cell, median reported, machine not otherwise idle. Treat the numbers as directional. Temporary files were deleted afterwards; no source file was edited.

## 1. How it works today

- `src/renderer/src/features/capture/capture-engine.ts` (singleton, mounted only by `widget-surface.tsx` through `use-session-capture.ts`): one `AudioContext({ sampleRate: 16000 })` (line 275) so Chromium does the resampling; one `pcm-tap` AudioWorklet per channel (mic, system); one VAD per channel.
- `pcm-tap.worklet.ts:15-39`: 128-sample quanta accumulated into 320-sample (20 ms) mono Float32 frames, posted to the renderer main thread (`postMessage`, transferred buffer) -> 50 messages/s per channel, 100/s with two channels.
- `capture-engine.ts:617-685`: each frame goes to `rig.vad.pushFrame`. The VAD closes a segment after 28 silent frames (560 ms) or at 12 s (`packages/overlay-core/src/vad.ts:106,108`), with 250 ms pre-roll.
- `capture-engine.ts:473-511`: segment Float32 -> `floatTo16BitPcm` -> `Uint8Array` (`pcm16`) -> `window.api.transcription.submitSegment` = `ipcRenderer.invoke` (`preload/index.ts:202-203`). Payload is a structured-cloned object with a binary `Uint8Array`, NOT JSON-serialised arrays. 32 KB per second of speech.
- `main/ipc/transcription.ipc.ts:118-120` -> `TranscriptionService.submit` (`transcription-service.ts:782-836`): validates, queues (max 20), `pump` decodes ONE segment at a time across both channels (`:986`, `inFlight`).
- `pump` (`:1014-1017`): `encodeWav16(pcm16)` -> `createSherpaTranscription.transcribe` (`sherpa-transcription.ts:104-138`): `decodeWav16` back to Float32, `encodeUtterance` (4 B sample rate + 4 B byte length + float32), a NEW `WebSocket` per segment, sent in <= 10 KiB frames, one JSON reply with `text` and `ys_log_probs`.
- Result -> `speechFromTranscription` (confidence/echo filters) -> `await appendAndBroadcast` (`mkdir` + `appendFile` of one JSONL line, then `webContents.send` to all windows) -> `settle`.
- Spawn command (`sherpa-process.ts:94-105,180-185`), one child per session run, port from `findFreePort()` (`engine-process.ts:35-44`), `stdio: ["ignore","ignore","pipe"]`, env `DYLD_LIBRARY_PATH=<sherpa>/lib`, no `cwd`:
  `sherpa-onnx-offline-websocket-server --port=<free> --num-work-threads=4 --tokens=… --encoder=…/encoder.int8.onnx --decoder=…/decoder.int8.onnx --joiner=…/joiner.int8.onnx --model-type=nemo_transducer`
  Everything else is the upstream default: `--provider=cpu`, `--num-threads=2`, `--max-batch-size=5`, `--max-utterance-length=300`, `--decoding-method=greedy_search`, `--log-file=./log.txt`, `--num-io-threads=1` (defaults read from the binary's `--help`).
- Readiness (`sherpa-process.ts:142-171,234-257`): poll every 250 ms with a WebSocket that sends 100 ms of silence; ready on the first reply. 60 s timeout.
- Lifecycle: `start()` at session start (`index.ts:894`), `stop()` at session close kills the child (SIGTERM, SIGKILL after 3 s, `sherpa-process.ts:245-251`). ADR-0036 supervisor restarts on exit/wedge (3 in 5 min, backoff 1/5/15 s). Orphan record file `runtimes/sherpa-onnx.json` reaped by `cleanupOrphanedEngine`.
- Distribution: engine binary + `libonnxruntime.dylib` (30 MB) staged into `apps/desktop/engines/` by `scripts/stage-engines.sh` (arm64 only) and shipped through `extraResources` (`electron-builder.yml:37`). Weights (4 files, 670,478,772 bytes = 639.4 MiB, 652 MB of which is the encoder) downloaded in-app from Hugging Face at a pinned revision, SHA-256 per file, staged in `<dir>.partial`, renamed in one step.

## 2. Findings

### F1 — The engine listens on all interfaces, unauthenticated, and exits on a malformed payload

**Severity:** high
**Status:** CONFIRMED (listening address); HYPOTHESIS (remote DoS consequence, macOS firewall prompt)
**Where:** `apps/desktop/src/main/transcription/sherpa-process.ts:94-105` (no host flag exists) and `:180`. Reproduced: starting the bundled binary with `--port=47123` and running `lsof -nP -iTCP:47123 -sTCP:LISTEN` printed `TCP *:47123 (LISTEN)` (IPv4 wildcard). `--help` has no `--host/--address` option. The migration guide already predicted it (`docs/specs/2026-09-26-parakeet-v3-migration-guide.md:166`) and the shipped code never acted on it.
**Failure scenario / cost:** any machine on the same network can connect to the random port (a 65k scan finds it in seconds), send a few bytes of garbage and the server process exits (documented in `sherpa-process.ts:24-26`). The supervisor reads that as `engine-crashed`, restarts three times (1 s, 5 s, 15 s), then goes `down` with `crash-loop` (`transcription-service.ts:625-632`); the person loses transcription mid-call until they press Retry. A peer can also spend the user's CPU by streaming 300 s utterances (`--max-utterance-length` default 300, the app never sets it). On macOS with the application firewall on, a non-loopback listener from a freshly signed binary is likely to trigger the "accept incoming connections?" dialog on first session (not verified).
**Suggested fix:** (a) build sherpa-onnx from source in CI with the listener changed to the loopback address (one line in `offline-websocket-server-impl.cc`: `tcp::v4()` -> `address_v4::loopback()`), pin the archive hash (also closes F13); (b) always pass `--max-utterance-length=15` (server rejects anything longer than the app can produce; max segment is 12 s + pre-roll); (c) longer term, replace the websocket server by a stdin/stdout or Unix-socket helper over the C API, which also removes F2, F7-framing and the per-segment connection. Expected gain: removes the LAN attack surface and the firewall prompt; (b) is a free one-line hardening.

### F2 — The engine writes an unbounded `log.txt` into its inherited working directory

**Severity:** medium (high for a packaged app, HYPOTHESIS)
**Status:** CONFIRMED (dev), HYPOTHESIS (packaged)
**Where:** `sherpa-process.ts:180-185` passes no `--log-file` and no `cwd`; the binary's default is `./log.txt` (`--help`: "Logs are appended to this file (default = ./log.txt)"). Evidence on disk: `apps/desktop/log.txt`, 830,538 bytes, 10,067 lines, first entry 2026-09-25, last 2026-10-16, two lines (connect/disconnect) per decoded segment; gitignored by luck (`.gitignore:71`). The server also printed a `Decode: size: N` line on stderr per batch in the CoreML run; whether the CPU path does the same was not checked (open question 8).
**Failure scenario / cost:** in dev the file grows forever in the repo directory (about 80 bytes/segment, tens of MB over months). In a packaged app launched from Finder the cwd is `/` (HYPOTHESIS: standard macOS behaviour), where `/log.txt` is not writable; what the server does when its log cannot be opened was not tested and could be a silent no-op or a startup failure that would only show in the Finder-launched build.
**Suggested fix:** pass `--log-file=<userData>/logs/sherpa-onnx.log` (or `/dev/null`) and `cwd: userData`; rotate it with the app's existing log policy. Add an assertion in `sherpaServerArgs` tests. Gain: removes a latent packaged-build failure and disk growth.

### F3 — `--num-work-threads=4` is not what made decoding fast; the real thread knob, `--num-threads`, is left at 2

**Severity:** medium
**Status:** CONFIRMED on synthetic speech (n=6 per cell); the documented 278 ms -> 84 ms claim could not be reproduced
**Where:** `sherpa-process.ts:89-94` ("two work threads put the median segment at 278 ms and four at 84 ms"); the same claim is repeated in `apps/documentation/src/content/docs/desktop/transcription-engines.mdx:91`. `--num-work-threads` is the websocket server's pool size (per `--help`: "Thread pool size for neural network computation and decoding"), `--num-threads` is the ONNX Runtime intra-op thread count for the network (default 2). The service only ever has one request in flight (`transcription-service.ts:986`), so extra work threads have nothing to run.
**Measured (median ms per decode, one request in flight):**

| flags                                   | 10.9 s utterance | first 3 s | note |
| --------------------------------------- | ---------------- | --------- | ---- |
| work=4 (shipped)                        | 377              | 105       |      |
| work=2                                  | 377              | 109       |      |
| work=1                                  | 367              | 102       |      |
| work=4, num-threads=4                   | 234              | 114       |      |
| work=1, num-threads=4                   | 243              | 78        |      |
| work=2, num-threads=2, max-batch-size=1 | 349              | 103       |      |

Two parallel 3 s requests: 122-258 ms across configs (n=4, noisy, inconclusive on whether the server batches them usefully).
**Failure scenario / cost:** the shipped setting costs nothing extra that I could measure, but it hides the real lever: an 11 s segment decodes 36% faster (377 -> ~240 ms) with `--num-threads=4`, while the short segments typical of conversation (1-5 s) do not change. Real-time factor is about 0.035 (28x real time) either way, so latency is not decode-bound (see F7). The doc claim may have measured a different thing (first-decode effect, thermal state, other load).
**Suggested fix:** set `--num-threads=4 --num-work-threads=1 --max-batch-size=1 --max-utterance-length=15` explicitly and re-run `scripts/bench-stt.ts realtime` on real two-speaker audio before keeping it; correct the doc sentence. Gain: up to ~35% on long segments only; lower CPU wake-ups from fewer idle threads (not measured).

### F4 — CoreML is a dead end for this int8 model on this Mac (record it so nobody retries it blindly)

**Severity:** low (information)
**Status:** CONFIRMED (one run, synthetic speech)
**Where:** the bundled `lib/libonnxruntime.dylib` contains `CoreMLExecutionProvider` and the server accepts `--provider=coreml` (`--help`: "cpu, cuda, coreml"); the app never passes `--provider` (`sherpa-process.ts:94-105`), i.e. CPU. The migration guide explicitly refuses to promise CoreML (`2026-09-26-parakeet-v3-migration-guide.md:186`).
**Measured:** `--provider=coreml --num-work-threads=1`: server listening after 16.4 s (CPU: 1.7 s with a warm page cache), first real decode 3,028 ms, median 11 s utterance 3,305 ms (CPU: 377 ms, so 8.8x slower), median 3 s utterance 156 ms (CPU: 105 ms). The int8 quantised graph is evidently mostly not supported by the CoreML EP (HYPOTHESIS for the reason) and falls back to CPU with partition overhead.
**Suggested fix:** none for the int8 checkpoint. If Neural Engine acceleration is ever wanted, it needs a different export (fp16/fp32 encoder, ~2.4 GB class, HYPOTHESIS on size) and its own benchmark; not worth it while RTF is 0.035.

### F5 — The model is loaded for every session and killed at every Stop (cold start on the critical path)

**Severity:** medium
**Status:** CONFIRMED (code); load time MEASURED warm only
**Where:** `transcription-service.ts:424-473` (`start` -> `prepare` -> spawn), `:718-745` (`stop` kills the handle), `index.ts:894` and `:910` (start at session start, stop at session close). `engines.ts:81-82` spawns a new `startSherpaServer` each time. The 2026-10-13 spec rejected a warm standby (`docs/specs/2026-10-13-transcription-reliability.md:509`, "another ~1.2 GB resident") and the migration guide left idle retention for later (`:205`).
**Failure scenario / cost:** every new session pays model load before any text exists. Measured with the model already in the page cache: "Started!" in 1.69 s, plus a ~35 ms readiness decode. The spec quotes ~8 s from a cold disk cache (`2026-10-13-transcription-reliability.md:402`), which I did not re-measure (needs a cache purge). Segments submitted meanwhile are queued, not lost (queue 20, `:249`), so the visible cost is first-text delay of 2-8 s on every session, plus a Stop -> Start in quick succession briefly running two ~0.6-1.1 GB children (the old one is reaped asynchronously, `:742`).
**Suggested fix:** decouple the child's lifetime from the run: spawn on app ready (or when Home opens the start-session screen) and keep it alive for N idle minutes after the last session (the guide's 5 min starting policy), then stop. Needs the service to own an `EngineLease` shared across runs. Expected gain: first-session-after-launch becomes load-hidden-behind-UI, back-to-back sessions start decode-ready in 0 s. Cost: ~0.6 GB resident while idle (measured RSS, see below). Medium effort.

### F6 — Memory figures in the docs do not match what the server shows right after load

**Severity:** low (documentation honesty, informs F5)
**Status:** CONFIRMED for one sample, not a steady-state measurement
**Where:** `engine-record.ts:11` and `2026-10-13-transcription-reliability.md:509` say the child is "~1.2 GB resident".
**Measured:** RSS 1,099,808 KB at the moment the port opened, 625,872 KB two seconds later, before any decode. I did not capture RSS after sustained decoding (my sampling for later runs was broken), so the true steady-state and long-session figure is open (see Open questions).
**Suggested fix:** record RSS after the first decode and after a 60-minute replay in `docs/` so the keep-alive decision in F5 has a real number.

### F7 — End-of-speech to text is dominated by the 560 ms VAD hangover; there are no partials

**Severity:** medium
**Status:** CONFIRMED (code + decode timings); end-to-end on-screen latency HYPOTHESIS (not instrumented in the UI)
**Where:** `packages/overlay-core/src/vad.ts:106` (`silenceFramesToEndSegment: 28` = 560 ms) and `:108` (`maxSegmentSeconds: 12`); decode in `transcription-service.ts:1014`; commit in `:1079`. No fixed debounce exists in main (verified: the only timers are the 1 s health tick, gap coalescing 2 s, decode deadline, restart backoff).
**Cost:** perceived delay after the last word = 560 ms hangover + queue wait (0 when idle) + decode (about 100 ms for a 3 s segment, about 380 ms for 11 s, measured) + append/broadcast (a `mkdir` and one `appendFile`, sub-millisecond class, not measured) = roughly 0.7-1.0 s. A continuous monologue is cut only at 12 s, so the first text of a long answer appears 12 s + decode after it starts. Because RTF is 0.035, a re-decode of the growing open segment every ~1.5 s (provisional captions, `docs/specs/2026-09-04-provisional-live-captions-roadmap.md`) would cost about 0.1-0.4 s of CPU per 1.5 s of speech on one channel, i.e. well under one core.
**Suggested fix:** (a) tuning the hangover is the sibling audit's call; from a pure latency view each 100 ms removed is a straight 100 ms off every utterance. (b) Add provisional ("grey") captions from periodic re-decodes of the open segment, discarded when the closed segment commits. Gain: first words visible about 1.5-2 s after speech starts instead of after the hangover; effort medium (needs a non-persisted event type and a renderer state).

### F8 — Per-segment format round trip and a new socket per segment

**Severity:** low
**Status:** CONFIRMED (code); cost estimated, not timed
**Where:** `capture-engine.ts:481-482,508` (concatenate Float32, quantise to Int16), `transcription-service.ts:1014-1017` (wrap in WAV), `sherpa-transcription.ts:105-106` (`decodeWav16` loops `getInt16` per sample into Float32, `encodeUtterance` copies again), `:107` (`new WebSocket` per segment), `:118-121` (each 10 KiB frame is `payload.subarray().slice().buffer`, another copy per frame).
**Cost:** a 12 s segment is 192,000 samples = 768 KB float payload = 75 frames and about five passes over the data in main. That is single-digit milliseconds against a 100-380 ms decode; the extra Int16 quantisation is lossless enough not to matter. The server log shows a connect and disconnect per segment, which is also what produces F2's file.
**Suggested fix:** low priority. If the WebSocket server is kept, send the payload as one binary message built once from the Int16 samples (skip WAV and the Float32 intermediate) and reuse one connection per run if the server allows multiple utterances per connection (the Python client closes per utterance; unverified). Expected gain under 10 ms per segment; do it only together with F1c.

### F9 — Capture-state reporting and the 10 Hz meter keep the renderer and every window busy during silence

**Severity:** low-medium
**Status:** CONFIRMED (code); render cost not measured
**Where:** `capture-engine.ts:395-398` (`publish` always builds a new snapshot object) and `:1314-1321` (every 100 ms `publish({ micLevel, systemLevel })` even when both are 0); consumers read the whole snapshot through `useSyncExternalStore` (`use-capture.ts:38-42`, `use-capture-snapshot.ts:5-9`, used by `widget/widget.tsx:667`, `widget/rail-selectors.tsx:125`), so each consumer re-renders 10 times a second for the whole session (36,000 renders/hour each). Separately `capture-engine.ts:456-459` sends `reportCaptureState` every 1 s (+ on every speaking toggle), main runs `emit()` for each (`transcription-service.ts:853,1147-1149`), which re-derives health and broadcasts the full `TranscriptionEngineState` to every window (`transcription.ipc.ts:160`): at least 3,600 invokes and 3,600 broadcasts per hour per window, none of them carrying new information when nothing changed.
**Suggested fix:** skip `publish` when the quantised levels did not change (or move the meter to its own store), and in `reportCaptureState` (service) call `emit()` only when `speakingChannels`, health or gaps changed. Expected gain: removes the steady idle CPU of the overlay renderer (magnitude not measured).

### F10 — A hidden overlay may throttle the capture heartbeat and watchdog and trip the 3 s staleness rule

**Severity:** medium
**Status:** HYPOTHESIS (needs a live test)
**Where:** overlay `close` hides instead of quitting (`main/overlay/overlay-window.ts:56-58,153-156`); capture is owned by the widget window only (`renderer/src/features/widget-surface/widget-surface.tsx:28-38`); its `webPreferences` (`overlay-window.ts:106-113`) do not set `backgroundThrottling: false` (the rail popover does, `rail-popover-window.ts:59`). The heartbeat is `setInterval(reportCaptureState, 1000)` (`capture-engine.ts:458`) and the liveness watchdog is also a 1 s interval (`:906`). Main marks inputs lost when the last capture report is older than 3 s (`packages/overlay-core/src/transcription-health.ts:79,129`).
**Failure scenario / cost:** Chromium throttles timers of hidden pages (to 1 Hz, and after about 5 minutes hidden to once per minute for chained timers when the page is not audible; the capture context has no audible output). If a person hides the overlay during a long call, the heartbeat could stop arriving, health would flip to "inputs lost" and false capture gaps could be recorded while audio frames (message events, not timers) keep flowing.
**Suggested fix:** set `backgroundThrottling: false` on the overlay window while a session runs (as the rail popover does), or drive the heartbeat from the worklet message stream instead of a timer. Verify first by hiding the overlay for 6+ minutes in a live session and reading `transcription.health` logs.

### F11 — The installed model is trusted by file existence only

**Severity:** medium-low
**Status:** CONFIRMED (code)
**Where:** `sherpa-process.ts:116-130` (`resolveSherpaRuntime` uses `access()` on the four files), `transcription-model.ipc.ts:60-61` (`onDisk` = `existsSync`). Verification happens only inside the download (`model-download.ts:202-206`).
**Failure scenario / cost:** a truncated or damaged `encoder.int8.onnx` (disk-full copy, restoring a partial backup, a leftover `parakeet-v3-backup-before-in-app-test` style folder renamed back) passes the check, the child exits during load, the supervisor spends 1 + 5 + 15 s of restarts and the session ends `down` with a stderr tail as the only clue.
**Suggested fix:** compare `stat().size` of each file with `catalog.files[].bytes` in `resolveSherpaRuntime` (four `stat` calls, no hashing) and report `model-missing`/`model-corrupt` with a re-download action; hash only on an explicit "Verify" action. Gain: turns a 21 s crash loop into an immediate, actionable message.

### F12 — Three sources of truth for the checkpoint, no test tying them, and superseded checkpoints are never reclaimed

**Severity:** medium-low
**Status:** CONFIRMED
**Where:** directory name in `parakeet-catalog.json` (`"directory"`) vs the constant `PARAKEET_MODEL_DIR` (`sherpa-process.ts:37`) vs hard-coded file names in `sherpaServerArgs` (`:99-102`) and `resolveSherpaRuntime` (`:120-125`) vs the catalog's file list used by the downloader (`parakeet-download.ts:71-92`). No test compares them (`parakeet-catalog.test.ts` only validates shape). Nothing deletes old checkpoints or retired engines: on this machine `models/parakeet/` holds `parakeet-tdt-0.6b-v2-int8`, `parakeet-v3-backup-before-in-app-test` and the live v3 (1.9 GB total), plus `models/whisper` (1.5 GB), `models/vad` and `runtimes/whisper-server`, all left from before ADR-0025.
**Failure scenario / cost:** a catalog bump that changes `directory` or a file name updates the download target but the engine keeps spawning against the old constant, so the download "succeeds" and transcription still says model missing. Users upgrading from builds with Whisper/v2 carry about 1.5-3 GB of unreachable files forever.
**Suggested fix:** derive `PARAKEET_MODEL_DIR` and the three file names from `PARAKEET_CATALOG` (single source) and add one test asserting `catalog.directory` equals what `parakeetModelDirectory` ends with; add a one-time cleanup that offers to delete model directories not named by the current catalog and the retired Whisper/VAD directories. Gain: prevents a silent breakage on the next checkpoint change; reclaims ~1.5-3 GB for upgraders.

### F13 — Engine distribution is macOS arm64 only; the other platform targets ship no engine

**Severity:** medium (distribution)
**Status:** CONFIRMED (code)
**Where:** `scripts/setup-local-sherpa.sh:40` (exits unless Darwin-arm64), `scripts/stage-engines.sh:48` (`lipo -archs`, fails if not arm64), `electron-builder.yml:37` (`extraResources: engines` applied to every target) while `win:` (`:98`) and `linux:` (`:106`) targets exist and `system-audio-capture.ts` implements a Windows loopback path. `sherpa-process.ts:75` builds the binary path without `.exe`; `:184` sets only `DYLD_LIBRARY_PATH` (Windows needs the DLL directory on `PATH`, Linux `LD_LIBRARY_PATH` or rpath); `engine-record.ts:37-53` shells out to `ps`, which does not exist on Windows, so `childStartTime` would be null and an orphan would be logged and never reaped. Intel Macs are also unsupported.
**Failure scenario / cost:** a `package:win` or `package:linux` build produces an app that captures audio but reports `engine-missing` on every session, and would ship the arm64 macOS binaries inside the Windows installer.
**Suggested fix:** per-platform engine staging (`engines/<platform>-<arch>/`), pinned archive hashes per platform, platform-specific library env and executable suffix, and a Windows process-identity implementation (or `taskkill` by PID + creation time). If only macOS arm64 is in scope for release, say so in `electron-builder.yml` and drop `win`/`linux` targets so a build cannot silently succeed.

### F14 — The sherpa runtime archive is downloaded without a checksum, and the bundled binary's integrity is never checked

**Severity:** medium
**Status:** CONFIRMED (code); signing of the shipped copy HYPOTHESIS
**Where:** `scripts/setup-local-sherpa.sh:17-19` ("KNOWN GAP … pins no checksum for the prebuilt archive"), `:53` (`curl -L` straight from GitHub releases then `tar xjf`). `scripts/stage-engines.sh` hashes the three staged files into `engines/manifest.json` but nothing compares the hashes against a trusted value, at build or at runtime (`bundled-engines.ts` only checks the directory exists). `codesign -dv` on the staged `engines/sherpa-onnx/bin/...` reports `Signature=adhoc`; whether electron-builder re-signs nested `extraResources` binaries with the Developer ID was not verified.
**Suggested fix:** pin the archive SHA-256 in the script and fail on mismatch (same pattern as the weights); verify `manifest.json` hashes in `stage-engines.sh` against the pinned values; confirm with `codesign -dv --verbose=4` on a built `.app`. Combine with F1a so the pinned artefact is the patched build.

### F15 — The orphan reaper runs only at the next session start, not at app launch

**Severity:** low
**Where:** `transcription-service.ts:527` (`if (first) await cleanupOrphans(...)` inside `prepare`), `engine-record.ts:124-170`. There is no parent-death mechanism for the child (no process group tie, `spawn` without `detached`, the server does not read stdin).
**Failure scenario / cost:** after a main-process crash or SIGKILL the engine keeps 0.6-1.1 GB resident (F6) until the person starts another session, which may be days. The reaping logic itself (identity by executable and start time, owner check) is sound and unit-tested with stubs.
**Suggested fix:** also call `cleanupOrphans` once at `app.whenReady()` (cheap: one JSON read and, if a record exists, two `ps` calls). Gain: leftover memory is released at next launch instead of next session.

### F16 — Download progress is broadcast per network chunk, unthrottled

**Severity:** low
**Status:** HYPOTHESIS on chunk count
**Where:** `model-download.ts:184-191` calls `onProgress` after every `reader.read()`; `transcription-model.ipc.ts:115-118` forwards each one with `broadcast(...)` to every window.
**Cost:** a 652 MB encoder arriving in 16-64 KiB chunks is roughly 10,000-40,000 IPC messages (times the number of windows) during one download, each triggering renderer state updates. The same path is shared with the LLM downloader (`llm-models.ipc.ts`).
**Suggested fix:** throttle to about 4 messages per second or per 0.5% change, always emit the final value. Gain: removes a burst of IPC and renders while the machine is also busy writing 670 MB.

### F17 — Downloads have no automatic retry/backoff and use one connection; hashing re-reads the file

**Severity:** low
**Status:** CONFIRMED (code); UI behaviour on failure not checked
**Where:** `model-download.ts:139-146` (first transport error returns `failed`), `:159-163` (any non-OK status returns `failed`), `parakeet-download.ts:90` (returns that outcome immediately), `model-download.ts:202` (`hashFile` second pass over up to 652 MB after the last byte).
**Cost:** resume works (Range + `.partial`, 206/416 handled, 30 s stall timeout, tests in `model-download.test.ts`), but a transient failure at 90% requires the person to press the button again. The extra hash pass is on the order of a second on this hardware (not timed).
**Suggested fix:** wrap `downloadModel` in a small retry loop (3 attempts, 1/4/10 s backoff, only for `failed` that is not a 4xx) and feed the hash incrementally while writing when starting from byte 0. Gain: fewer manual retries on flaky Wi-Fi; <1 s saved per install.

### F18 — Test coverage gaps around the engine launch

**Severity:** low
**Status:** CONFIRMED
**Where / what:**

- Covered: wire format and result parsing (`sherpa-transcription.test.ts`), probe spacing, spawn-error and orphan-record lifecycle (`sherpa-process.test.ts`, with `/bin/sh -c "sleep 30"` as the child), supervisor, drain, queue and crash paths (132 tests in `transcription-service.test.ts`), catalog shape, download resume/verify/atomic install (`model-download.test.ts`, `parakeet-download.test.ts`), orphan identity logic (`engines.test.ts`, with stubbed `ps`), and one end-to-end replay with the real binary (`e2e/transcription-replay.spec.ts`).
- Not covered: the actual argument list from `sherpaServerArgs` (nothing would fail if `--num-work-threads` were dropped or F2 fixed); `catalog.directory` == `PARAKEET_MODEL_DIR` (F12); size/integrity of an installed model (F11); that stderr is bounded after readiness; a `startSherpaServer` stop path where SIGTERM is ignored (the 3 s SIGKILL timer, `sherpa-process.ts:248`); the real `ps` implementation of `processStartTime`; progress-event rate (F16); any test that the child is gone after a main-process kill. `src/main/transcription/__fixtures__/fake-whisper-server.cjs` is referenced by nothing (stale since ADR-0025).
  **Suggested fix:** add an args snapshot test, the catalog/constant equality test, and delete the dead fixture.

## 3. Optimisation opportunities, ranked by expected gain / effort

1. Add `--max-utterance-length=15`, `--log-file=<userData>/logs/...`, `cwd: userData` to the spawn (F1b, F2). One small edit in `sherpa-process.ts:94-105,180`; hardening plus removes a packaged-build risk.
2. Derive directory and file names from the catalog and add the equality test (F12). Small; prevents a silent breakage on the next checkpoint.
3. Size-check the installed model before spawn (F11). Small; turns a 21 s crash loop into an immediate message.
4. Run `cleanupOrphans` at app ready (F15). Trivial.
5. Set `--num-threads=4` and drop the unexplained claim from the docs after a real-audio re-measure (F3). Small code, needs one benchmark run; about 35% on long segments only.
6. Throttle download progress and meter publishes; skip no-op `emit()` (F16, F9). Small; reduces idle CPU and IPC.
7. Keep the engine alive across sessions / prewarm on Home (F5). Medium effort, removes 2-8 s from first text per session; costs about 0.6 GB resident while idle.
8. Provisional captions by periodic re-decode of the open segment (F7). Medium; biggest perceived-latency win because decode is 28x real time and the hangover plus the 12 s cap are what the person waits on.
9. Patch sherpa-onnx to bind loopback, build in CI, pin hashes (F1a, F14); then per-platform staging (F13). Larger effort, required before any public release.
10. Replace the WebSocket server by a helper over the C API (F1c, F8). Largest effort; only worth it if (9) is judged too costly to maintain.
11. Not worth doing now: CoreML (F4, measured slower), parallel decode of mic and system (RTF 0.035 makes serial decoding sufficient; the queue only grows after a restart, worst case about 20 x 0.38 s), bypassing the WAV round trip (F8, under 10 ms).

## 4. Verified OK

- PCM crosses IPC as binary, not JSON: `capture-engine.ts:508` makes a `Uint8Array`, `preload/index.ts:202-203` passes it to `ipcRenderer.invoke`; main validates it as `Uint8Array` (`transcription-service.ts:1202`). 640 B per 20 ms of speech.
- No JS resampling: the context is created at 16 kHz (`capture-engine.ts:275`), the worklet downmixes only (`pcm-tap.worklet.ts:24`).
- Worklet buffers are transferred, not copied (`pcm-tap.worklet.ts:57-58`).
- Warm-up is sufficient: with the shipped probe (100 ms of silence, `sherpa-process.ts:133-140`) the first real 10.9 s decode took 376 ms against a steady 377 ms (MEASURED), so no extra warm-up decode is needed.
- Memory growth is bounded: queue capped at 20 (`transcription-service.ts:249,822-827`); segment length capped at `(12+1) s` of PCM (`:251,1206`); `recentThem` pruned by echo window (`:1033-1034`); waiters release timer and listener (`:952-958`); stderr tail kept to 20 chunks (`sherpa-process.ts:188-191`); stdout is ignored so it cannot fill a pipe (`:181`); one `AbortController` and one deadline timer per decode, both cleared in `finally` (`:1000-1012,1134-1137`). Only two small per-run structures grow with session length: `seen` sets of sequence numbers (`:447,819`) and `outstanding` is pruned on settle; at one segment every few seconds this is a few KB per hour.
- Per-segment WebSocket is closed in `finally` and on abort (`sherpa-transcription.ts:111-116,135-137`); the abort listener is `{ once: true }`; no listener accumulates across utterances.
- A wedged or dead child is detected and replaced: decode deadline `min(10 s, 4 s + audio/2)` (`transcription-service.ts:120-122`), two timeouts in a row => kill and restart (`:1118-1124`), exit watcher (`:563-571`), crash-loop cap (`:625-632`), in-flight segment retried once (`:653-665`).
- Spawn failure does not throw uncaught in main (`sherpa-process.ts:204-206`); readiness probes are spaced 250 ms (`:57,235`).
- Quit path waits for the child (`index.ts:988`, `transcription-service.ts:745-755`); stop uses SIGTERM then SIGKILL after 3 s (`sherpa-process.ts:245-251`).
- Download integrity: per-file SHA-256 before rename, `.partial` resume with Range, stale/oversize partial handling, 30 s stall timeout, all-or-nothing directory rename, disk-space precheck (`model-download.ts`, `parakeet-download.ts:61-100`, `transcription-model.ipc.ts:104-110`); revision pinned to a commit hash with a validating regex (`parakeet-catalog.ts:33,54`).
- Engine binary dependencies resolve without `DYLD_LIBRARY_PATH`: `otool -l` shows `LC_RPATH @loader_path/../lib`, so the env var at `sherpa-process.ts:184` is redundant on macOS (and may be stripped for hardened binaries; harmless).
- No health polling after readiness; the only post-readiness traffic is one short-lived socket per segment (the idle CPU of the server was not measured, only RSS: 626 MB 2 s after load).
- Disk append per transcript event is a plain `appendFile` (`packages/overlay-core/src/event-log.ts:132-137`), so `await appendAndBroadcast` in `pump` is not a meaningful latency term.

## 5. Open questions for the reviewer

1. Real two-speaker, human-recorded audio: re-run `bun scripts/bench-stt.ts realtime` with `--num-threads=2` vs `4` to settle F3 and to confirm the 278 -> 84 ms claim or correct the docs. My fixture was synthetic.
2. Steady-state RSS of the child after a 60-minute replay and after the first long decode (F6); needed before choosing the keep-alive window in F5.
3. Cold-disk load time (page cache purged, or after a reboot, or on first launch of the signed bundle with Gatekeeper/XProtect scanning the 652 MB file): the spec says about 8 s, I measured only 1.7 s warm.
4. Does the packaged, Finder-launched app work with the server's `./log.txt` default (F2)? Needs a built `.app`; also check whether the macOS firewall prompts for the wildcard listener (F1).
5. Does hiding the overlay for more than 5 minutes break the capture heartbeat (F10)? Needs a live session and the `transcription.health` log.
6. Is Windows/Linux in scope for the first release? If not, F13 reduces to removing the unbuilt targets; if yes, it is the largest piece of distribution work.
7. Does the server accept several utterances on one connection (would allow dropping the per-segment socket in F8)? Not tested.
8. Is the "Decode: size: N" batch log on stderr (observed in the CoreML run) emitted in normal CPU runs too, and at what volume after hours of use? Only the 20-chunk tail is kept, so memory is safe either way.
