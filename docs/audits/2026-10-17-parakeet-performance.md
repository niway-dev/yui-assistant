# Audit — Parakeet: performance, runtime and distribution (2026-10-17)

**Branch** `feat/home-v2-design` · **Head** `9160a77` · **Status of this document:** reviewed
**Method.** A Sonnet subagent read the engine code and, because the app was not to be run, started
the bundled `sherpa-onnx-offline-websocket-server` by hand against the installed model with an
11 s synthetic (`say`) clip, one server start per configuration, six decodes per cell
(`raw/parakeet-performance.md`, "Measurement notes"). Fable re-read the cited code, re-ran the
binary's `--help` to confirm the flag defaults, and confirmed the on-disk evidence (`log.txt`).
Numbers are directional: synthetic speech, machine not idle, no cold-cache run.

## Verdict in one minute

- **Decoding is not the bottleneck.** The engine runs at roughly 28× real time on CPU (an 11 s
  segment in ~0.38 s, a 3 s segment in ~0.1 s). Perceived latency is the 560 ms VAD hangover, the
  12 s cap on a monologue, and the per-session cold start. The shipped `--num-work-threads=4` is
  the websocket pool size and does nothing with one request in flight; the knob that matters,
  `--num-threads` (ONNX intra-op), is left at its default of 2 (F3).
- **Three cheap hardening gaps in the spawn command** (`sherpa-process.ts:94-105,180-185`): the
  server binds to all interfaces with no authentication and exits on a malformed payload (F1);
  it writes an unbounded `./log.txt` into whatever directory it inherits (there is an 830 KB one in
  `apps/desktop/` today; a Finder-launched packaged app's cwd is probably `/`) (F2); and
  `--max-utterance-length` is left at 300 s.
- **Distribution is macOS arm64 only** while `win:` and `linux:` targets exist in
  `electron-builder.yml`, and the sherpa archive is fetched with no pinned checksum (F13, F14).
  Decide whether the first release is macOS-only and make the build fail otherwise.
- **CoreML is a dead end for this int8 checkpoint** (measured 8.8× slower, 16 s start). Record it
  so nobody retries it.
- Memory and listeners are bounded; warm-up is sufficient; PCM crosses IPC as binary.

## How it works today (verified)

- Renderer: one `AudioContext` at 16 kHz, one `pcm-tap` worklet per channel posting 20 ms frames
  (50 messages/s per channel); VAD closes a segment after 560 ms of silence or at 12 s; the
  segment is quantised to int16 and sent as a `Uint8Array` over `ipcRenderer.invoke`
  (`capture-engine.ts:473-518`; structured clone, not JSON).
- Main: `TranscriptionService.submit` validates (≤ 13 s), queues (max 20), decodes one segment at
  a time (`transcription-service.ts:249,986`), wraps in WAV, opens **a new WebSocket per segment**
  (`sherpa-transcription.ts:104-138`), gets `text` + `ys_log_probs`.
- Spawn (`sherpa-process.ts:94-105,180-185`), one child per session run, `stdio: ["ignore",
"ignore", "pipe"]`, `DYLD_LIBRARY_PATH` set, **no `cwd`**:
  `--port=<free> --num-work-threads=4 --tokens=… --encoder=encoder.int8.onnx --decoder=… --joiner=… --model-type=nemo_transducer`.
  Upstream defaults for everything else (confirmed from `--help`): `--provider=cpu`,
  `--num-threads=2`, `--max-batch-size=5`, `--max-utterance-length=300`,
  `--decoding-method=greedy_search`, `--log-file=./log.txt`.
- Readiness: poll every 250 ms with 100 ms of silence over a WebSocket; 60 s timeout. Measured:
  first real decode 376 ms vs steady 377 ms, so the probe is enough.
- Lifecycle: start at session start, SIGTERM then SIGKILL after 3 s at close; ADR-0036
  supervisor restarts 3× in 5 min with 1/5/15 s backoff; orphan record reaped at the next session
  start.
- Distribution: binary + `libonnxruntime.dylib` staged by `scripts/stage-engines.sh` (arm64
  only) into `extraResources`; weights (~640 MiB, 4 files) downloaded in-app from a pinned
  Hugging Face revision with per-file SHA-256, `.partial` resume and atomic rename.

## Measurements (synthetic 11 s clip, median ms, one request in flight)

| Flags                                  | 10.9 s clip | first 3 s |
| -------------------------------------- | ----------- | --------- |
| `--num-work-threads=4` (shipped)       | 377         | 105       |
| `--num-work-threads=2`                 | 377         | 109       |
| `--num-work-threads=1`                 | 367         | 102       |
| `--num-work-threads=4 --num-threads=4` | 234         | 114       |
| `--num-work-threads=1 --num-threads=4` | 243         | 78        |
| `--provider=coreml`                    | 3 305       | 156       |

Server RSS: 1.10 GB at the moment the port opened, 626 MB two seconds later, before any decode;
steady state after decoding not captured. Start with a warm page cache: 1.7 s ("Started!");
the spec's ~8 s cold figure was not re-measured. CoreML start: 16.4 s.

## Findings

| ID                  | Severity                           | Reviewer verdict                                           | Title                                                                                                                                                    |
| ------------------- | ---------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1                  | high                               | listening address confirmed; remote consequence hypothesis | Listens on all interfaces, unauthenticated, exits on malformed payload                                                                                   |
| F2                  | medium (high packaged, hypothesis) | confirmed in dev                                           | Unbounded `./log.txt` in the inherited cwd                                                                                                               |
| F3                  | medium                             | measured on synthetic speech                               | `--num-work-threads` is the wrong knob; `--num-threads` left at 2; the doc's 278→84 ms claim not reproduced                                              |
| F5                  | medium                             | confirmed                                                  | Model loaded per session, killed at Stop                                                                                                                 |
| F7                  | medium                             | confirmed                                                  | Latency is VAD hangover + 12 s cap; no partials                                                                                                          |
| F10                 | medium                             | hypothesis                                                 | Hidden overlay may throttle the capture heartbeat and trip the 3 s staleness rule                                                                        |
| F13                 | medium (distribution)              | confirmed                                                  | Engine staging is macOS arm64 only; win/linux targets exist                                                                                              |
| F14                 | medium                             | confirmed                                                  | Sherpa archive has no pinned checksum; staged hashes never compared                                                                                      |
| F11                 | medium-low                         | confirmed                                                  | Installed model trusted by file existence only                                                                                                           |
| F12                 | medium-low                         | confirmed                                                  | Three sources of truth for the checkpoint; old checkpoints never reclaimed (~3 GB here)                                                                  |
| F4                  | low (information)                  | measured                                                   | CoreML 8.8× slower for int8                                                                                                                              |
| F6, F8, F9, F15–F18 | low                                | as in raw                                                  | RSS docs, per-segment copies, 10 Hz meter / 1 Hz state, orphan reaper only at session start, unthrottled download progress, no download retry, test gaps |

### F1 — All-interfaces listener

- **Where:** `sherpa-process.ts:94-105` (no host flag; the binary has none), `:24-26` (documents
  that a malformed payload kills the process). Reproduced by the subagent: `lsof` shows
  `TCP *:<port> (LISTEN)`.
- **What fails:** a LAN peer can find the random port and crash the engine with a few bytes; the
  supervisor restarts 3× then goes `down` with `crash-loop`; transcription stops mid-call until
  Retry. A peer can also stream 300 s utterances. macOS's application firewall may prompt for a
  non-loopback listener on first session (not verified).
- **Fix:** (b) now: `--max-utterance-length=15` (the app never produces more than 12 s + pre-roll).
  (a) before a public release: build sherpa-onnx in CI with the listener on loopback (one line in
  `offline-websocket-server-impl.cc`), pin the archive hash (closes F14). (c) long term: a
  stdin/stdout or Unix-socket helper over the C API, which also removes F2 and the per-segment
  socket.

### F2 — `log.txt`

- **Where:** `sherpa-process.ts:180-185` (no `--log-file`, no `cwd`); `apps/desktop/log.txt`,
  830 538 bytes, 10 067 lines from 2026-09-25 to 2026-10-16, two lines per segment; gitignored.
- **Fix:** `--log-file=<userData>/logs/sherpa-onnx.log` (or `/dev/null`) and `cwd: userData`; add
  an args snapshot test. Verify the packaged Finder-launched app once (Q4).

### F3 — Thread flags

- **Where:** `sherpa-process.ts:89-94` (comment: "two work threads put the median segment at
  278 ms and four at 84 ms"), repeated in `transcription-engines.mdx:91`. `--help`:
  `--num-work-threads` is the thread pool for the server; `--num-threads` runs the network
  (default 2). The service never has more than one request in flight.
- **Fix:** set `--num-threads=4 --num-work-threads=1 --max-batch-size=1 --max-utterance-length=15`
  explicitly, re-run `scripts/bench-stt.ts realtime` on real two-speaker audio, then correct the
  doc sentence. Gain ~35% on long segments only; short conversational segments unchanged.

### F5 — Cold start per session

- **Where:** `transcription-service.ts:424-473` (start → prepare → spawn), `:718-745` (stop kills),
  `main/index.ts:894,910`. The reliability spec rejected a warm standby for the ~1.2 GB cost.
- **Fix:** an `EngineLease` owned by the service: spawn on app ready or when Home opens, keep
  alive N idle minutes after the last session. Cost ~0.6 GB resident while idle (measured once);
  needs the steady-state RSS first (Q2).

### F7 — Latency and partials

End-of-speech to text ≈ 560 ms hangover + queue wait + 0.1–0.4 s decode. A monologue shows
nothing for 12 s. Because RTF ≈ 0.035, re-decoding the open segment every ~1.5 s for provisional
grey captions would cost well under one core. Tuning the hangover belongs to the accuracy audit.

### F10 — Hidden overlay throttling (hypothesis)

- **Where:** `overlay-window.ts:104-114` (no `backgroundThrottling: false`; the rail popover sets
  it, `rail-popover-window.ts:59`); heartbeat and watchdog are 1 s `setInterval`s in
  `capture-engine.ts`; main marks inputs lost after 3 s without a report.
- **Fix:** set `backgroundThrottling: false` while a session runs, or drive the heartbeat from the
  worklet message stream. Verify by hiding the overlay 6+ minutes and reading
  `transcription.health`.

### F11 / F12 — Model identity

- `resolveSherpaRuntime` checks the four files with `access()` only; a truncated encoder passes
  and the session ends `down` after a 21 s crash loop. Compare `stat().size` with the catalog's
  `bytes` (no hashing) and report `model-corrupt` with a re-download action.
- `PARAKEET_MODEL_DIR` (`sherpa-process.ts:37`), the hard-coded file names (`:99-102,120-125`)
  and `parakeet-catalog.json` are three sources with no test tying them; a catalog bump would
  download to one place and spawn against another. Derive from the catalog; one equality test.
  Old `v2`, Whisper and VAD folders are never reclaimed (~3 GB on this machine); offer a one-time
  cleanup.

### F13 / F14 — Distribution

- `scripts/stage-engines.sh:48` fails unless arm64; `electron-builder.yml:37` ships `engines/` to
  every target while `win:` (`:98`) and `linux:` (`:106`) exist; `engine-record.ts:37-53` shells
  out to `ps` (absent on Windows); the binary path has no `.exe`; only `DYLD_LIBRARY_PATH` is set.
  A Windows/Linux build succeeds and reports `engine-missing` on every session.
- `setup-local-sherpa.sh:17-19` documents "KNOWN GAP: pins no checksum"; `stage-engines.sh` writes
  hashes to `manifest.json` that nothing compares; the staged binary is ad-hoc signed and whether
  electron-builder re-signs nested `extraResources` was not verified.
- **Fix:** if the first release is macOS arm64 only, say so and drop the `win`/`linux` targets so a
  build cannot silently succeed; otherwise per-platform staging with pinned hashes and a Windows
  process-identity implementation. Pin the archive SHA-256 now either way.

## Recommended order of work

1. Spawn hardening in one edit: `--max-utterance-length=15`, `--log-file`, `cwd`, plus an args
   snapshot test (F1b, F2, F18).
2. F12 single source for the checkpoint + equality test; F11 size check; F15 `cleanupOrphans` at
   `app.whenReady()`.
3. F3 `--num-threads=4` after one real-audio benchmark; fix the doc claim.
4. F9 / F16 change-only emits and throttled download progress (shared with long-calls F12).
5. F14 pin the archive hash; decide F13 (macOS-only release or per-platform work).
6. F5 engine lease; F7 provisional captions (medium each; biggest perceived wins).
7. F1a loopback build in CI before any public release; F1c helper over the C API only if (6) is
   judged too costly to maintain.
8. Not now: CoreML, parallel mic/system decode, bypassing the WAV round trip (< 10 ms).

## Open questions for the owner

1. Re-run `bun scripts/bench-stt.ts realtime` with `--num-threads=2` vs `4` on real audio to
   settle F3 and correct or confirm the 278→84 ms doc claim.
2. Steady-state RSS after a 60-minute replay (needed for the keep-alive decision, F5).
3. Cold-disk load time (first launch of a signed bundle with Gatekeeper scanning 652 MB).
4. Does the packaged, Finder-launched app work with the `./log.txt` default? Does the firewall
   prompt?
5. Does hiding the overlay for 5+ minutes break the heartbeat (F10)?
6. Is Windows/Linux in scope for the first release (F13)?

## Not verified

- Everything above marked hypothesis, and all numbers on real two-speaker audio or a cold cache.
- Whether the server accepts several utterances per connection (would allow dropping the
  per-segment socket).

Raw findings, the full measurement notes and "Verified OK": `raw/parakeet-performance.md`.
