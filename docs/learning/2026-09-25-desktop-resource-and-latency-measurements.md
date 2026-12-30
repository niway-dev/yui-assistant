# Desktop app resource and latency measurements

**Date:** 2026-09-25 · **Machine:** MacBook M5 Pro, 24 GB, macOS 26.6.2 ·
**Build:** `apps/desktop/out/` built 2026-09-25 14:04 from `main` at `fea81fe`
plus uncommitted work in progress. This is an unpackaged Electron 44.1.1 run,
not a signed `.app`.

The question: a new macOS-first voice capture / personal memory app is being
considered, and it might reuse this codebase. Before choosing between Electron,
Swift, Tauri or a hybrid, we needed real numbers for this app's footprint,
startup, microphone acquisition and Parakeet engine, not generic framework
figures. The evaluation that uses these numbers was a conversation, not a
document. This file keeps the evidence.

## 1. Method

- **App measurements.** A Playwright `_electron` script launched the built
  entry point (`out/main/index.js`) with a throwaway `--user-data-dir`, the same
  way `e2e/app.spec.ts` does. The run used a fresh profile, so the base window
  opens on onboarding and no transcription or reasoning runtime is started.
  The developer's running dev instance was measured separately and was never
  touched.
- **Memory** is macOS `phys_footprint` from `footprint -p <pid>`, summed over
  the Electron main process and every descendant (`pgrep -P`, recursively).
  RSS under-reports on macOS because of memory compression, so it is not used.
- **CPU** is `ps -o %cpu` and `top -l`, summed over the same process tree.
- **Microphone** timings were taken inside the base window's renderer with
  `performance.now()`. The script ran the same calls the app makes
  (`getUserMedia({ audio: true })`, then `AudioContext({ sampleRate: 16000 })`)
  and waited for the first non-zero sample on an `AnalyserNode`. The
  microphone permission was already granted to the dev `Electron.app` identity.
- **Parakeet** was measured directly against the installed
  `sherpa-onnx-offline-websocket-server` v1.13.8 and
  `parakeet-tdt-0.6b-v2-int8`, using the same arguments as `sherpaServerArgs`
  (4 threads) and the same wire format as `sherpa-transcription.ts`. The
  payloads were synthetic: 100 ms of silence for the readiness probe and a
  220 Hz tone for decode timing. That means the latency figures measure
  compute cost, not accuracy. For real speech, see
  `2026-09-22-streaming-stt-spike.md`.

Both scripts are in the appendix. They measure the app these numbers were
taken from, not the current `main`. Since then:

- Parakeet moved from v2 to **v3** (ADR-0022).
- Whisper was removed (ADR-0025).

To re-measure the current engine, point `M` in Appendix B at
`parakeet-tdt-0.6b-v3-int8`. The stack evaluation that uses these numbers is
`2026-09-25-capture-app-stack-evaluation.md`.

**Re-run on 2026-09-28** with the appendix scripts exactly as printed, against
the same `out/` build:

- Cold launch to rendered navigation took 2,819 ms; warm launches took
  612–785 ms.
- Memory was 390 MB after launch and 312 MB idle.
- **Idle CPU was 15–32 %.**
- `getUserMedia` took 362 ms, with the first sample at 406 ms, and the same
  AEC/NS/AGC settings as below.
- Parakeet decode latencies were within ±5 ms of those below.

The tables below are the 2026-09-25 run.

## 2. Results

### 2.1 Startup

| Run                                        | `electron.launch` returned | Base window rendered its navigation |
| ------------------------------------------ | -------------------------- | ----------------------------------- |
| 1 (first launch after the build, cold-ish) | 975 ms                     | **1,703 ms**                        |
| 2                                          | 279 ms                     | 824 ms                              |
| 3                                          | 245 ms                     | 650 ms                              |
| 4                                          | 205 ms                     | **574 ms**                          |

"Rendered" means `getByRole("navigation", { name: "Invisible Assistant" })`
was visible. Launch-to-hotkey-ready is not measured separately:
`registerGlobalShortcuts` runs inside `bootstrap()`, before windows finish
loading.

### 2.2 Memory

Fresh throwaway instance (three `BrowserWindow`s, so three renderers):

| Process         | 3 s after launch | +20 s idle |
| --------------- | ---------------- | ---------- |
| Main            | 67 MB            | 67 MB      |
| GPU             | 143 MB           | 87 MB      |
| Network service | 7 MB             | 7 MB       |
| Renderer        | 52 MB            | 52 MB      |
| Renderer        | 38 MB            | 45 MB      |
| Renderer        | 41 MB            | 41 MB      |
| **Total**       | **348 MB**       | **299 MB** |

After the microphone test, the total was 291 MB, and a 9 MB audio service
process had appeared.

Developer's dev instance (`electron-vite dev`, up for 2 h 37 min, no session
running): main 71 MB, GPU 77 MB (164 MB peak), renderers 61 / 60 / 63 MB,
network 11 MB. **About 343 MB in total.**

At idle, Chromium's processes (GPU + renderers + network) account for about
230 of the 299 MB (**~77 %**). The hub's threshold for "Electron is fine, a
rewrite is not justified" is under ~150 MB idle
(`general-knowledge/desktop/electron-vs-tauri.md`). Today the app sits at about
twice that.

### 2.3 Idle CPU — an open problem

| Instance                 | Idle CPU (sum over the process tree)                                                     |
| ------------------------ | ---------------------------------------------------------------------------------------- |
| Fresh throwaway, +23 s   | 11.1 → 13.5 → 19.0 → 19.6 → 19.7 % (five samples, 1 s apart)                             |
| Dev instance, 2 h 37 min | GPU ~9 % + one renderer ~7 %, continuously; 19 min 22 s + 15 min 48 s of accumulated CPU |

The other two renderers and the main process sat at 0 %. **The cause is not
identified.** `YuiFace` in its `idle` state has no infinite animation, so the
face is ruled out for the base window. The leading suspect is the
`vibrancy` / `visualEffectState: "active"` material from
`overlay/glass-material.ts` on windows that are hidden, but nothing confirms
it. A Chromium performance trace of each renderer is the next step. An app
meant to stay resident all day cannot ship with this, whatever the stack.

### 2.4 Microphone acquisition

| Step                                                  | Time       |
| ----------------------------------------------------- | ---------- |
| `getUserMedia({ audio: true })` resolved              | **366 ms** |
| First non-zero sample through a 16 kHz `AudioContext` | **485 ms** |

What the track actually reported (`getSettings()`):

- 48 kHz, one channel, 16-bit, 10 ms latency, default device. `AudioContext`
  resamples it to 16 kHz.
- **`echoCancellation`, `noiseSuppression` and `autoGainControl` are all
  `true`.** `mic-capture.ts` passes `audio: true` with no constraints, so
  Chromium's voice-call processing runs on every transcription input. That is
  worth revisiting for STT quality independently of any stack decision.

The native equivalent (`AVAudioEngine` input tap) was **not measured**, so no
comparison is claimed.

### 2.5 Parakeet engine (sherpa-onnx websocket server)

| Metric                                         | Result                                            |
| ---------------------------------------------- | ------------------------------------------------- |
| Spawn → first successful decode (readiness)    | **1,197 ms** (first run), **719 ms** (second run) |
| Footprint, loaded and idle                     | **533 MB**                                        |
| Footprint after 15 decodes                     | **846 MB**                                        |
| CPU while loaded and idle                      | 0.0 %                                             |
| Decode latency, 2 s segment (5 runs)           | 76 / 75 / 78 / 73 / 73 ms                         |
| Decode latency, 5 s segment                    | 170 / 172 / 183 / 170 / 170 ms                    |
| Decode latency, 12 s segment (the VAD maximum) | 403 / 389 / 386 / 385 / 382 ms                    |

Latency includes opening a websocket per segment, exactly as the app does.
The 2026-09-22 spike measured 1.21 GB peak RSS and p50 65 ms / p95 228 ms on
real speech segments. Those figures are consistent with these.

## 3. What the numbers imply

- **Parakeet is not the latency problem.** A 12 s segment decodes in under
  0.4 s. What a person waits on is the engine starting (0.7–1.2 s, paid per
  session today because `TranscriptionService.start()` spawns it) and the
  microphone opening (~0.4–0.5 s).
- **Keeping Parakeet resident costs 0.5–0.85 GB.** A permanent capture feature
  must choose between that and a cold start on every hotkey. An idle-timeout
  unload is the middle ground.
- **Most idle memory is Chromium, and it is multiplied by three windows.**
  Destroying hidden renderers, or a host that keeps no renderer alive while
  idle, is where the savings are. The main process alone is about 67 MB.
- **Idle CPU is a defect to fix before anything else.** It is not evidence for
  or against Electron until its cause is known.
- **Chromium's AEC, NS and AGC are on by default.** This is a one-line
  constraint change, and it matters for dictation quality.

## 4. Not measured

- Memory and CPU during a live session: the capture engine and whisper-server
  or Parakeet running inside the app, and llama-server generating. The
  2026-09-22 spike records Qwen 4B at 3.1 GB and whisper-server at 1.65 GB
  peak.
- End-to-end latency inside the app (stop → transcript event), and
  hotkey → callback latency.
- Long-running memory growth or leaks (no multi-hour soak with a session
  active).
- Battery impact.
- A packaged, signed build. The numbers above come from the unpackaged
  `electron` binary.
- Any native (Swift / AVAudioEngine / CoreML) comparison figure.

## Appendix A — app measurement script

Run from `apps/desktop` after `bun run build`. It opens the microphone for
about half a second.

```js
// measure.mjs — node measure.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { _electron: electron } = require(
  require.resolve("@playwright/test", { paths: [process.cwd()] }),
);
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execSync } from "node:child_process";

const ENTRY = join(process.cwd(), "out/main/index.js");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tree = (pid) => [
  pid,
  ...execSync(`pgrep -P ${pid} || true`)
    .toString()
    .split("\n")
    .filter(Boolean)
    .flatMap((c) => tree(Number(c))),
];
function footprint(pids) {
  let total = 0;
  for (const p of pids) {
    const m = execSync(`footprint -p ${p} 2>/dev/null || true`)
      .toString()
      .match(/phys_footprint: ([\d.]+) (KB|MB|GB)/);
    if (m) total += m[2] === "GB" ? m[1] * 1024 : m[2] === "KB" ? m[1] / 1024 : Number(m[1]);
  }
  return Math.round(total);
}
const cpu = (pids) =>
  execSync(`ps -o %cpu= -p ${pids.join(",")}`)
    .toString()
    .split("\n")
    .filter(Boolean)
    .map(Number)
    .reduce((a, b) => a + b, 0);

for (let run = 0; run < 4; run++) {
  const dir = mkdtempSync(join(tmpdir(), "ia-measure-"));
  const t0 = Date.now();
  const app = await electron.launch({ args: [ENTRY, `--user-data-dir=${dir}`] });
  const tLaunch = Date.now() - t0;
  const page =
    app.windows().find((p) => p.url().includes("surface=main")) ??
    (await app.waitForEvent("window", { predicate: (p) => p.url().includes("surface=main") }));
  await page.getByRole("navigation", { name: "Invisible Assistant" }).waitFor();
  const result = { run, tLaunch, tUi: Date.now() - t0 };
  if (run === 0) {
    await sleep(3000);
    const pids = tree(app.process().pid);
    result.afterLaunchMb = footprint(pids);
    await sleep(20000);
    result.idleMb = footprint(pids);
    result.idleCpu = [];
    for (let i = 0; i < 5; i++) {
      result.idleCpu.push(cpu(pids));
      await sleep(1000);
    }
    result.mic = await page.evaluate(async () => {
      const t0 = performance.now();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      const tGum = performance.now() - t0;
      const ctx = new AudioContext({ sampleRate: 16000 });
      await ctx.resume();
      const analyser = ctx.createAnalyser();
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      let tFirst = null;
      while (performance.now() - t0 < 3000) {
        analyser.getFloatTimeDomainData(buf);
        if (buf.some((v) => v !== 0)) {
          tFirst = performance.now() - t0;
          break;
        }
        await new Promise((r) => setTimeout(r, 5));
      }
      const settings = stream.getAudioTracks()[0].getSettings();
      stream.getTracks().forEach((t) => t.stop());
      await ctx.close();
      return { tGum, tFirst, settings };
    });
  }
  console.log(JSON.stringify(result));
  await app.close();
  rmSync(dir, { recursive: true, force: true });
  await sleep(1500);
}
```

## Appendix B — Parakeet server script

It needs `bash apps/desktop/scripts/setup-local-sherpa.sh` to have run first.

```js
// sherpa.mjs — node sherpa.mjs
import { spawn, execSync } from "node:child_process";
import { join } from "node:path";

const U = `${process.env.HOME}/Library/Application Support/desktop`;
const R = join(U, "runtimes/sherpa-onnx/v1.13.8");
const M = join(U, "models/parakeet/parakeet-tdt-0.6b-v2-int8");
const port = 47123;
const fp = (pid) => {
  const m = execSync(`footprint -p ${pid}`)
    .toString()
    .match(/phys_footprint: ([\d.]+) (MB|GB)/);
  return m ? (m[2] === "GB" ? m[1] * 1024 : +m[1]) : null;
};

// Same wire format as sherpa-transcription.ts: int32 LE sample rate, int32 LE byte length, float32 samples.
function utterance(seconds, freq) {
  const sr = 16000,
    s = new Float32Array(sr * seconds);
  for (let i = 0; i < s.length; i++)
    s[i] = freq ? 0.2 * Math.sin((2 * Math.PI * freq * i) / sr) : 0;
  const p = new Uint8Array(8 + s.byteLength),
    v = new DataView(p.buffer);
  v.setInt32(0, sr, true);
  v.setInt32(4, s.byteLength, true);
  p.set(new Uint8Array(s.buffer), 8);
  return p;
}
function send(payload, timeout = 5000) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    ws.binaryType = "arraybuffer";
    const timer = setTimeout(() => {
      ws.close();
      resolve(null);
    }, timeout);
    ws.onopen = () => {
      for (let o = 0; o < payload.length; o += 10240)
        ws.send(payload.subarray(o, Math.min(o + 10240, payload.length)).slice().buffer);
    };
    ws.onmessage = () => {
      clearTimeout(timer);
      ws.close();
      resolve(performance.now() - t0);
    };
    ws.onerror = ws.onclose = () => {
      clearTimeout(timer);
      resolve(null);
    };
  });
}

const t0 = performance.now();
const child = spawn(
  join(R, "bin/sherpa-onnx-offline-websocket-server"),
  [
    `--port=${port}`,
    "--num-work-threads=4",
    `--tokens=${M}/tokens.txt`,
    `--encoder=${M}/encoder.int8.onnx`,
    `--decoder=${M}/decoder.int8.onnx`,
    `--joiner=${M}/joiner.int8.onnx`,
    "--model-type=nemo_transducer",
  ],
  { stdio: "ignore", env: { ...process.env, DYLD_LIBRARY_PATH: join(R, "lib") } },
);

let readyMs = null;
while (performance.now() - t0 < 60000) {
  if ((await send(utterance(0.1), 2000)) !== null) {
    readyMs = performance.now() - t0;
    break;
  }
  await new Promise((r) => setTimeout(r, 50));
}
const idleMb = fp(child.pid);
const latency = {};
for (const s of [2, 5, 12]) {
  latency[`${s}s`] = [];
  for (let i = 0; i < 5; i++) latency[`${s}s`].push(Math.round(await send(utterance(s, 220))));
}
const afterMb = fp(child.pid);
await new Promise((r) => setTimeout(r, 3000));
const idleCpu = execSync(`ps -o %cpu= -p ${child.pid}`).toString().trim();
child.kill("SIGTERM");
console.log(
  JSON.stringify({ readyMs: Math.round(readyMs), idleMb, afterMb, idleCpu, latency }, null, 1),
);
```
