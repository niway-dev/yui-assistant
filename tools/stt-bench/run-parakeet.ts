/**
 * Parakeet runner over the sherpa-onnx offline websocket server — the same
 * path the app itself would use, and the one that needs no npm install.
 *
 * Prefer this over `run-parakeet.cjs`: that one talks to the `sherpa-onnx-node`
 * addon, which is an extra dependency and cannot run inside Electron at all
 * ("External buffers are not allowed"). It is kept because it measures decode
 * cost without a socket in the path; this one measures what the product would
 * actually pay.
 *
 * Start the server first (`engines.sh parakeet`), then:
 *   `bun tools/stt-bench/run-parakeet.ts <segments-dir> [--url ws://127.0.0.1:18200]`
 *
 * Prints one JSON line per segment, the same shape `run-whisper.ts` prints, so
 * `score.ts` reads either without knowing which engine produced it. Per-token
 * log probabilities ride along: they are the confidence signal Whisper's inert
 * `no_speech_prob` never gave us (D25).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readWav16, type SegmentIndexEntry } from "./segment";
import { transcribeSamples } from "./sherpa-ws-client";

const [dir] = process.argv.slice(2);
const urlAt = process.argv.indexOf("--url");
const url = urlAt === -1 ? "ws://127.0.0.1:18200" : (process.argv[urlAt + 1] ?? "");
if (!dir) {
  console.error("usage: bun tools/stt-bench/run-parakeet.ts <segments-dir> [--url ws://…]");
  process.exit(2);
}

const index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8")) as {
  segments: SegmentIndexEntry[];
};

for (const segment of index.segments) {
  const { sampleRate, samples } = readWav16(join(dir, segment.file));
  const startedAt = performance.now();
  const result = await transcribeSamples(samples, sampleRate, { url });
  console.log(
    JSON.stringify({
      engine: "parakeet",
      ...segment,
      elapsedMs: Math.round(performance.now() - startedAt),
      text: result.text,
      tokenLogProbs: result.tokenLogProbs,
    }),
  );
}
