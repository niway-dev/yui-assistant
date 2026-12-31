# The confidence gate in real sessions: it drops speech, not noise

**Date:** 2026-10-24 · **Machine:** MacBook Pro (Mac16,8), Apple M4 Pro, 24 GB ·
**Engine:** Parakeet TDT v3 through `sherpa-onnx-offline-websocket-server`
v1.13.8 · **Gate:** mean token log-prob < -0.3 drops the segment
([ADR-0023](../adr/0023-per-token-confidence-filter.md)).
**Status:** research only; nothing in the pipeline changed. This note exists so the
work can resume when it has priority.

## Why

The owner asked on 2026-10-23 whether the "Silero VAD" input filter was still in the
app and whether the current input stage is the best we can have. The short history:

- [ADR-0016](../adr/0016-silero-vad-gate-in-whisper-server.md) put Silero VAD in
  front of Whisper on 2026-09-22 because 66% of microphone segments in one meeting
  were an invented "Thank you." ([measurements](./2026-09-22-silero-vad-gate.md)).
- [ADR-0025](../adr/0025-one-transcription-engine.md) removed Whisper on
  2026-09-28, and the Silero gate went with it: it was a whisper-server flag.
- [ADR-0023](../adr/0023-per-token-confidence-filter.md) gave Parakeet a speech gate
  of its own: the mean per-token log-prob of a segment, dropped below -0.3. The
  threshold came from 12 English clips. The ADR's reopen condition is "real
  sessions show the gate dropping speech the owner said, or letting invented text
  through", with the evidence arriving through `transcription.segmentDropped`.
- The 2026-10-13 reliability spec
  ([spec](../specs/2026-10-13-transcription-reliability.md)) built the measurement
  harness (`tools/stt-bench/gate-report.ts`, PR #128) and put "replacing the energy
  VAD with a neural one" out of scope. Nobody has run the harness on Spanish yet.

So the question became: does the evidence ADR-0023 asked for exist now, and what
does it say?

## Conditions

- Source: the app's own JSONL logs, `<userData>/logs/desktop-2026-10-2{0,1,2,3,4}.jsonl`
  (file names are UTC days; the `10-24` file holds the evening of 2026-10-23 local).
- Events read: `transcription.segmentScored` (one per segment the engine returned,
  with `channel`, `durationMs`, `chars`, `meanTokenLogProb`, `kept`) and
  `transcription.segmentDropped`.
- Sessions: 17 Parakeet-era sessions since 2026-09-28 hold 137 kept `Me`/`Them`
  turns in their `transcript.md`. The sessions of 2026-10-23 and 2026-10-24 (UTC)
  were the owner speaking **Spanish** into the microphone, mostly alone.
- Limits: the log keeps the score and the length of a dropped segment, not its text.
  "Likely real speech" below is an inference from length and duration, not a
  transcript. No corpus was run; the harness's Spanish arm is still unexecuted.

## Results

### The gate drops most of what the microphone produces

| Segments scored (2026-10-20 to 10-24)   | Count | Dropped       |
| --------------------------------------- | ----- | ------------- |
| All                                     | 469   | 290 (62%)     |
| Microphone channel (`me`)               | 417   | 275 (**66%**) |
| System channel (`them`)                 | 52    | 15 (29%)      |
| 2026-10-24 file alone (Spanish testing) | 173   | 141 (**81%**) |

Per UTC day: 10-20 32/80, 10-21 68/115, 10-22 22/34, 10-23 27/67, 10-24 141/173.

### What is being dropped does not look like noise

| Dropped segments by length | Count |
| -------------------------- | ----- |
| 1 to 5 characters          | 110   |
| 6 to 15                    | 78    |
| 16 to 40                   | 65    |
| 41 or more                 | 37    |

| Dropped segments by score | Count |
| ------------------------- | ----- |
| -0.3 to -0.4              | 51    |
| -0.4 to -0.6              | 103   |
| -0.6 to -1.0              | 101   |
| below -1.0                | 35    |

53 dropped segments are 30+ characters long and 3 to 12 s of audio, all on the
microphone channel, with scores from -0.30 to -0.85 (median -0.44). A keystroke or
a knock does not yield 12 s of audio and 49 characters of text; these are almost
certainly sentences the owner said. The short drops (110 segments of 1 to 5
characters) split evenly across durations under 600 ms, 600 to 1500 ms and over
1500 ms, so they are a mix of real one-word turns and non-speech.

Kept segments score p5 -0.28, p25 -0.22, median -0.16: the gate sits right at the
edge of the kept distribution, which is what a threshold tuned on a different
language looks like.

### The invented-text problem is gone from the kept transcript

Across the 137 Parakeet-era turns there is no "Thank you.", and the 15 most
frequent short turns are ordinary speech ("Yeah." ×11, "Mm-hmm.", "Okay.",
"Gracias.", "Hola."). The kept Spanish turns of 2026-10-24 are complete, coherent
sentences. Whatever noise reaches Parakeet is being caught, at the price above.

## What this settles

**The reopen condition of ADR-0023 is very likely met, on the "drops speech the
owner said" side.** The gate was calibrated on 12 English clips and is now running
on Spanish, where Parakeet's confidence sits lower even when its words are right
(it measured 4.54% WER on FLEURS Spanish in the
[2026-09-26 comparison](./2026-09-26-parakeet-v3-vs-whisper.md), so the words are
mostly right). Two thirds of what the owner says into the microphone never reaches
the transcript.

**Lowering the threshold alone is the fix ADR-0023 forbade, for a reason that still
holds.** A looser gate lets back in the typing-and-knocks segments that Parakeet
transcribes with middling confidence. ADR-0023 says it in its reopen clause: "If the
threshold cannot be made to hold on real audio, the rejected VAD-sidecar option is
the fallback, not a lower threshold." A neural VAD in front of the model and a
looser confidence gate behind it are complementary: the VAD removes non-speech at
the source, the gate stays as a safety net.

## What this does not settle

- How many of the 290 drops were speech. The log has no text; only the harness
  (`tools/stt-bench/gate-report.ts` on FLEURS/MLS/Common Voice Spanish) gives a
  false-drop rate with a reference transcript.
- Whether the right threshold is -0.5, -0.7 or per-language. Same harness.
- Whether a neural VAD would have kept the 53 long drops: it does not change the
  score, it changes which segments reach the engine. The gain is being allowed to
  loosen the gate.
- Anything about the system channel beyond "it drops less" (29%): it is Meet/Zoom
  audio, cleaner than a laptop microphone.

## The state of the art since September

- **Silero VAD v6** (2025-08-26; v6.2.3 on 2026-09-23). "16% less errors on noisy
  real-life data", ONNX model of 2.3 MB, MIT. v6.2 reworked training for
  out-of-distribution stability. Still the default choice in the industry; it is
  what NVIDIA's own Parakeet CTC pipeline puts in front of the model.
- **TEN VAD** (Agora, 2025). Smaller (0.3 to 0.7 MB), claims lower latency at
  speech-to-silence transitions and better precision than Silero on its own
  annotated set. One third-party deployment (LiveCap, Japanese live streams) reports
  false detections falling from 67% to under 5% after switching from Silero. Every
  head-to-head number is the vendor's; no independent benchmark was found.
- **sherpa-onnx v1.13.8**, the server we run: `offline-websocket-server.cc`
  registers `OfflineWebsocketServerConfig` and the thread/port options only. No VAD
  option. The project's `sherpa-onnx-vad-with-offline-asr` and its Node examples do
  combine Silero with offline ASR, but as a CLI and as an N-API addon, not as the
  websocket server. The "server flag" route that ADR-0016 used stays closed.
- **`sherpa-onnx-node`** (the N-API addon) does expose Silero VAD, but it throws
  "External buffers are not allowed" inside Electron 44.1.1
  (`apps/desktop/src/main/transcription/sherpa-process.ts`), which is why the engine
  is a child process in the first place. The same wall applies to its VAD class.

## The option ADR-0023 did not weigh

ADR-0023 rejected two shapes: spawn `sherpa-onnx-vad` per segment (a process launch
and two WAVs per 141 ms decode) and a second resident sidecar (real work, no upstream
server). There is a third shape: **Silero VAD in the renderer, through ONNX Runtime
Web (WASM), replacing the energy VAD where it already runs.**

- `packages/overlay-core/src/vad.ts` runs in the renderer today
  (`apps/desktop/src/renderer/src/features/capture/capture-engine.ts`), fed by the
  PCM tap at 16 kHz. Silero v5/v6 consumes 512-sample frames at 16 kHz, so the frame
  plumbing already exists.
- WASM, not a native addon: the Electron "External buffers" wall does not apply.
  `@ricky0123/vad-web` is the reference browser packaging (Silero + onnxruntime-web,
  assets served from the app bundle; its Node build was discontinued in October
  2024, which points at the renderer as the supported place anyway).
- No new process: nothing for ADR-0036's supervisor to watch, no new readiness
  state, no new health input for ADR-0035.
- Cost per 32 ms frame is in the order of a millisecond on this machine class;
  2.3 MB of model shipped with the app.
- The energy VAD's interface (open a segment, close it after silence, pre-roll,
  max-length cut) stays; only the "is this speech?" signal changes. The 250 ms
  pre-roll and 560 ms hangover need re-measuring against Silero's own
  `min_silence_duration`, or one of them goes.
- Trade-off: the renderer is a Chromium context; a WASM model competes with the UI
  for the same thread unless it runs in an AudioWorklet or a Worker. The reference
  packaging already does the worklet split.

This reopens ADR-0023 and the "neural VAD out of scope" line of the 2026-10-13
spec. It is a new ADR, not an edit of 0023 (decision text is never rewritten).

## Next steps, in order

1. **Run the harness on Spanish** (no code change): `tools/stt-bench/README.md`
   §"Is the confidence gate dropping real Spanish speech?" — FLEURS es_419, MLS es,
   Common Voice es, plus the noise arm. Read the false-drop rate at -0.3, the 5th
   percentile margin, and the threshold sweep. This turns "very likely" above into
   a number.
2. **If false drops are material**, write a spec in `docs/specs/` that: replaces the
   energy VAD with Silero v6 in the renderer via ONNX Runtime Web; recalibrates the
   gate threshold (global or per detected language) with the harness; keeps the
   gate as a safety net; measures CPU and latency against
   [2026-09-25](./2026-09-25-desktop-resource-and-latency-measurements.md). One new
   ADR for the VAD. Amend ADR-0023's threshold with a dated section.
3. **Consider TEN VAD** only with a measurement of our own on the harness's noise
   clips and a Spanish corpus; do not adopt on the vendor's numbers.
4. Nothing of this touches the current release.

## Reproducing this

From `~/Library/Application Support/desktop/logs` (macOS; the app's `userData`):

```sh
# scored vs dropped, per channel
grep -h segmentScored desktop-2026-10-2*.jsonl \
  | grep -oE '"channel":"[a-z]+".*"kept":(true|false)' \
  | sed -E 's/"channel":"([a-z]+)".*"kept":(true|false)/\1 \2/' | sort | uniq -c

# long drops that are probably speech
grep -h segmentScored desktop-2026-10-2*.jsonl | grep '"kept":false' \
  | grep -E '"chars":([3-9][0-9]|[0-9]{3})' | wc -l

# kept-score distribution
grep -h segmentScored desktop-2026-10-2*.jsonl | grep '"kept":true' \
  | grep -oE '"meanTokenLogProb":-?[0-9.]+' | cut -d: -f2 | sort -n
```

The transcripts are `<userData>/sessions/<id>/transcript.md`; `Me`/`Them` turns
are the lines starting with `**Me**` / `**Them**`.

## Sources

- Silero VAD releases: https://github.com/snakers4/silero-vad/releases
- TEN VAD: https://github.com/TEN-framework/ten-vad and the Agora LiveCap post:
  https://www.agora.io/es/blog/the-open-source-vad-upgrade-that-benefits-billions-of-live-stream-viewers
- sherpa-onnx offline websocket server source:
  https://github.com/k2-fsa/sherpa-onnx/blob/master/sherpa-onnx/csrc/offline-websocket-server.cc
- sherpa-onnx Node.js VAD examples:
  https://github.com/k2-fsa/sherpa-onnx/tree/master/nodejs-addon-examples
- Silero in the browser: https://github.com/ricky0123/vad
- NVIDIA Parakeet collection (Silero VAD as the CTC pipeline's preprocessing):
  https://catalog.ngc.nvidia.com/orgs/nvidia/-/collections/parakeet-tdt-0.6b/
