# Do live captions delay the final text?

**Date:** 2026-12-30 · **Machine:** MacBook M5, 24 GB, macOS 26.6.2, engine only ·
**Tooling:** `tools/stt-bench/contention-probe.ts`

## Question

Live captions re-decode the segment that is still open, on the same
sherpa-onnx server that produces the final text. A final opens its own
connection and never waits for a running preview, but both decodes share one
ONNX Runtime thread pool. When two people talk and the open audio is decoded
again every 600 ms, how much later does the final text arrive?

## Answer

**Not measurably at p95: previews on minus off was −13 ms with overlapping
speech** (per run −11, +1, −28). The limit set for this measurement was
250 ms, so the 600 ms interval and the 2×D rest stand. The slower fallback
(1000 ms, 4×D) was not needed and was not run.

A negative difference does not mean previews are free. With previews on, even
finals that never met a preview were about 20 ms faster, so a busier engine
appears to decode sooner than an idle one (a hypothesis; not tested). That
shift can hide part of the cost. Comparing finals that did collide with finals
did not puts the cost of a collision at a few milliseconds at most at the median and,
at p95, about 25 ms with the default threads and 55 ms with four. The worst
collided final was 119 ms slower than the same final
with previews off.

## Setup

- sherpa-onnx v1.13.8 offline websocket server, Parakeet TDT 0.6B v3 int8
  (encoder SHA-256 `acfc2b44…`), with the app's arguments:
  `--num-work-threads=4` and no `--num-threads` (the server's default is 2).
- Two channels on a real-time clock. Finals go through one serial queue.
  Previews: at most one per channel every 600 ms, 600 ms or more of open audio,
  latest wins, one at a time, channels alternating, none while a final is queued
  or in flight, a rest of 2×D after a preview of D ms, 2 s deadline.
- Speech is synthetic: macOS `say`, `Paulina` (es_MX) on the mic channel and
  `Samantha` (en_US) on the system channel, from
  `tools/stt-bench/fixtures/contention-{es,en}.txt`. 49 segments, median 3.1 s,
  longest 12.0 s; five come from the 12 s cut.
- Three runs per mode and schedule, 49 finals per run, the order of the modes
  alternating between runs. Warm-up decodes discarded.
- Run 2026-12-30, 00:50–01:43 (UTC−5), on AC power, on a machine in daily use.
  One-minute load: median 2.75, range 1.84–6.85 on 10 cores (screen recorder,
  antivirus and other desktop apps open).

```sh
tools/stt-bench/engines.sh start parakeet --port 18377
bun tools/stt-bench/contention-probe.ts .stt-bench/pool --url ws://127.0.0.1:18377
# then, for information only:
tools/stt-bench/engines.sh stop all
tools/stt-bench/engines.sh start parakeet --port 18377 --num-threads 4
bun tools/stt-bench/contention-probe.ts .stt-bench/pool --url ws://127.0.0.1:18377 --schedule overlap
```

Building `.stt-bench/pool` is in `tools/stt-bench/README.md`.

## Results

Times in milliseconds, three runs pooled. **Wait** is from segment close to
text. No final ever queued behind another (longest queue wait under 1 ms, `waitMs - decodeMs` in the `--out` file), so
final decode time equals the wait.

| Schedule | `--num-threads` | Previews | Finals | Wait p50 | Wait p95 | Wait max | p95 per run     |
| -------- | --------------- | -------- | ------ | -------- | -------- | -------- | --------------- |
| overlap  | default         | off      | 147    | 148      | 413      | 451      | 413 / 412 / 418 |
| overlap  | default         | on       | 147    | 137      | 400      | 464      | 402 / 413 / 390 |
| turns    | default         | off      | 147    | 148      | 413      | 673      | 413 / 414 / 400 |
| turns    | default         | on       | 147    | 138      | 414      | 452      | 413 / 409 / 426 |
| overlap  | 4               | off      | 147    | 117      | 291      | 321      | 291 / 286 / 292 |
| overlap  | 4               | on       | 147    | 104      | 295      | 414      | 307 / 290 / 282 |

Added at p95, on minus off: overlap **−13**, turns **+1**, overlap with four
threads **+4**.

### Previews

| Schedule, threads | Sent | Decoded | Replaced by a newer one | Segment closed first | Timed out | Decode p50 | Decode p95 | Finals started during a preview |
| ----------------- | ---- | ------- | ----------------------- | -------------------- | --------- | ---------- | ---------- | ------------------------------- |
| overlap, default  | 1083 | 829     | 190                     | 64                   | 0         | 116        | 310        | 25.9 %                          |
| turns, default    | 1083 | 1032    | 35                      | 16                   | 0         | 128        | 295        | 26.5 %                          |
| overlap, 4        | 1083 | 952     | 93                      | 38                   | 0         | 102        | 225        | 35.4 %                          |

### Collided and clear finals

The same final in the same run number, previews on minus off. **Collided**
means a preview was running when the final started.

| Schedule, threads | Collided | p50 | p95 | max  | Clear | p50 | p95 | max  |
| ----------------- | -------- | --- | --- | ---- | ----- | --- | --- | ---- |
| overlap, default  | 38       | −18 | +34 | +72  | 109   | −20 | +10 | +146 |
| turns, default    | 39       | −23 | +38 | +119 | 108   | −19 | +14 | +23  |
| overlap, 4        | 52       | −14 | +68 | +118 | 95    | −17 | +13 | +30  |

Final text was identical with previews on and off, in every run of the same
schedule and thread setting.

`--num-threads=4` made finals about 20–30 % faster with previews on or off.
That is information only: the app's arguments were not changed.

## Limits

- **Synthetic speech** with digital silence between utterances. No real
  microphone, room noise, echo or cross-talk, all of which move where the VAD
  cuts.
- **Not the app.** The probe models the designed scheduling; it does not run
  Electron, capture, IPC or the event log, nor the app's own preview scheduler.
- **One fast Mac.** Nothing here extrapolates to an M1 or a machine with fewer
  performance cores.
- **No backlog.** Finals never queued, so previews during a transcription
  backlog were not exercised. No Ask was waiting and no reasoning model was
  running beside the engine.
- **Caption quality, CPU use and battery** were not measured. For revision rate
  see [the streaming spike, section 6](2026-09-22-streaming-stt-spike.md).
