/**
 * Whisper runner: posts each segment to a standalone `whisper-server`, with
 * the app's own request shape (`whisper-server-transcription.ts`:
 * `response_format=verbose_json`, `temperature=0`, explicit language).
 *
 * The server is started by hand, exactly as `scripts/bench/README.md`
 * documents, so this script never touches the app's running engine. Prints one
 * JSON line per segment: the control arm of the comparison.
 *
 * Run: `bun tools/stt-bench/run-whisper.ts <segments-dir> [--port 18095] [--language es]`
 *
 * `--language` exists because the app pins English (`TRANSCRIPTION_LANGUAGE`)
 * and a Spanish benchmark run with `language=en` measures translation, not
 * transcription — it would understate Whisper and flatter whatever it is
 * compared against. The default stays `en`, which is what the product sends.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SegmentIndexEntry } from "./segment";

interface WhisperSegment {
  text?: unknown;
  avg_logprob?: unknown;
  no_speech_prob?: unknown;
  compression_ratio?: unknown;
}

async function transcribe(baseUrl: string, wavPath: string) {
  const form = new FormData();
  form.append("file", new Blob([readFileSync(wavPath)]), "segment.wav");
  form.append("response_format", "verbose_json");
  form.append("temperature", "0");
  form.append("language", language);
  const startedAt = performance.now();
  const response = await fetch(`${baseUrl}/inference`, { method: "POST", body: form });
  if (!response.ok) throw new Error(`whisper-server returned ${response.status}`);
  const body = (await response.json()) as { text?: unknown; segments?: unknown };
  const elapsedMs = Math.round(performance.now() - startedAt);
  const parts = Array.isArray(body.segments) ? (body.segments as WhisperSegment[]) : [];
  return {
    elapsedMs,
    text: typeof body.text === "string" ? body.text.trim() : "",
    // Kept per segment rather than averaged: a confidence rule would have to
    // act on the individual value, and whether `compression_ratio` is present
    // at all is one of the things this spike is checking.
    avgLogprob: parts.map((p) => (typeof p.avg_logprob === "number" ? p.avg_logprob : null)),
    noSpeechProb: parts.map((p) =>
      typeof p.no_speech_prob === "number" ? p.no_speech_prob : null,
    ),
    compressionRatio: parts.map((p) =>
      typeof p.compression_ratio === "number" ? p.compression_ratio : null,
    ),
  };
}

const [dir] = process.argv.slice(2);
const portIndex = process.argv.indexOf("--port");
const port = portIndex === -1 ? "18095" : (process.argv[portIndex + 1] ?? "18095");
const languageIndex = process.argv.indexOf("--language");
const language = languageIndex === -1 ? "en" : (process.argv[languageIndex + 1] ?? "en");
if (!dir) {
  console.error("usage: bun tools/stt-bench/run-whisper.ts <segments-dir> [--port N]");
  process.exit(2);
}
const index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8")) as {
  segments: SegmentIndexEntry[];
};
for (const segment of index.segments) {
  const result = await transcribe(`http://127.0.0.1:${port}`, join(dir, segment.file));
  console.log(JSON.stringify({ engine: "whisper", ...segment, ...result }));
}
