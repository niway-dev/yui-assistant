/**
 * Parakeet runner: decodes each segment with NVIDIA Parakeet TDT 0.6B v2
 * (int8) through sherpa-onnx's Node binding, and prints one JSON line per
 * segment in the same shape as `run-whisper.ts`.
 *
 * CommonJS and plain Node on purpose: `sherpa-onnx-node` is a native addon,
 * and whether it loads inside Electron's own Node is a separate question this
 * spike answers elsewhere. Nothing here is installed into the monorepo — the
 * spike's dependencies live in a scratch directory, passed in through
 * SHERPA_MODULE and PARAKEET_MODEL (see README.md).
 *
 * Run: `node spikes/streaming-stt/run-parakeet.cjs <segments-dir>`
 */
const fs = require("node:fs");
const path = require("node:path");

const sherpaModule = process.env.SHERPA_MODULE;
const modelDir = process.env.PARAKEET_MODEL;
if (!sherpaModule || !modelDir) {
  console.error("set SHERPA_MODULE (sherpa-onnx-node install) and PARAKEET_MODEL (model dir)");
  process.exit(2);
}
const sherpa = require(sherpaModule);

const dir = process.argv[2];
if (!dir) {
  console.error("usage: node spikes/streaming-stt/run-parakeet.cjs <segments-dir>");
  process.exit(2);
}

// Loaded once, outside the loop: model load is start-up cost the app would pay
// once per session, not per segment, and folding it in would flatter Whisper.
const loadStartedAt = Date.now();
const recognizer = new sherpa.OfflineRecognizer({
  modelConfig: {
    transducer: {
      encoder: path.join(modelDir, "encoder.int8.onnx"),
      decoder: path.join(modelDir, "decoder.int8.onnx"),
      joiner: path.join(modelDir, "joiner.int8.onnx"),
    },
    tokens: path.join(modelDir, "tokens.txt"),
    modelType: "nemo_transducer",
    numThreads: Number(process.env.PARAKEET_THREADS || "4"),
    debug: false,
  },
});
console.error(`model loaded in ${Date.now() - loadStartedAt} ms`);

const index = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8"));
for (const segment of index.segments) {
  const wave = sherpa.readWave(path.join(dir, segment.file));
  const startedAt = process.hrtime.bigint();
  const stream = recognizer.createStream();
  stream.acceptWaveform({ sampleRate: wave.sampleRate, samples: wave.samples });
  recognizer.decode(stream);
  const result = recognizer.getResult(stream);
  const elapsedMs = Math.round(Number(process.hrtime.bigint() - startedAt) / 1e6);
  console.log(
    JSON.stringify({
      engine: "parakeet",
      ...segment,
      elapsedMs,
      text: (result.text || "").trim(),
    }),
  );
}
