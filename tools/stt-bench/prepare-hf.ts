/**
 * Turns a slice of a public Hugging Face speech dataset into a segments
 * directory — the Spanish half of the confidence-gate measurement the
 * 2026-10-13 transcription reliability spec asks for before the -0.3 gate
 * moves (D11, ADR-0023).
 *
 * It reads rows through the Hugging Face datasets-server `/rows` API, so a
 * 50-clip sample is 50 small downloads, not a multi-gigabyte parquet shard,
 * and needs no parquet reader. Each clip is converted with ffmpeg to the
 * 16 kHz mono 16-bit WAV the app submits.
 *
 * Usage:
 *   bun tools/stt-bench/prepare-hf.ts <preset> <out-dir> [--limit N] [--offset N]
 *
 * Presets (all permissively licensed):
 *   mls-es            facebook/multilingual_librispeech, spanish/test   (CC-BY-4.0)
 *   common-voice-es   mozilla-foundation/common_voice_17_0, es/test     (CC0-1.0)
 *                     — gated: accept its terms on huggingface.co, then
 *                       export HF_TOKEN=<a read token> before running.
 *
 * FLEURS es_419 stays on `fetch-corpus.sh` + `prepare-fleurs.ts`: its
 * archive is pinned by hash there already.
 *
 * Reproducibility: the `/rows` API is not addressed by revision, but every
 * audio URL it returns names the dataset revision it was cut from. That
 * revision, the row range and the `corpusDigest` go into `manifest.json`;
 * two runs that print the same digest measured the same audio. Audio lands in
 * the out dir only — keep it under `.stt-bench/` (git-ignored); it is never
 * committed.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeManifest } from "./manifest";

interface Preset {
  dataset: string;
  config: string;
  split: string;
  /** The column holding the reference transcript. */
  textColumn: string;
  audioColumn: string;
  license: string;
  gated: boolean;
}

const PRESETS: Record<string, Preset> = {
  "mls-es": {
    dataset: "facebook/multilingual_librispeech",
    config: "spanish",
    split: "test",
    textColumn: "transcript",
    audioColumn: "audio",
    license: "CC-BY-4.0",
    gated: false,
  },
  "common-voice-es": {
    dataset: "mozilla-foundation/common_voice_17_0",
    config: "es",
    split: "test",
    textColumn: "sentence",
    audioColumn: "audio",
    license: "CC0-1.0",
    gated: true,
  },
};

/** The API's own page cap. */
const PAGE = 100;
const API = "https://datasets-server.huggingface.co/rows";

interface Row {
  row_idx: number;
  row: Record<string, unknown>;
}

function authHeaders(preset: Preset): Record<string, string> {
  const token = process.env.HF_TOKEN;
  if (preset.gated && !token) {
    throw new Error(
      `${preset.dataset} is gated: accept its terms on huggingface.co and set HF_TOKEN`,
    );
  }
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/**
 * The token goes to Hugging Face and nowhere else: an audio URL the API hands
 * back may point at another host (a CDN), which has no business seeing it.
 */
function isHuggingFaceHost(url: string): boolean {
  const host = new URL(url).hostname;
  return (
    host === "huggingface.co" ||
    host.endsWith(".huggingface.co") ||
    host === "hf.co" ||
    host.endsWith(".hf.co")
  );
}

/** A 16-bit mono WAV's duration, from its `data` chunk (ffmpeg may add a LIST chunk before it). */
function wavDurationMs(wav: Buffer, sampleRate: number): number {
  for (let at = 12; at + 8 <= wav.length; ) {
    const id = wav.toString("ascii", at, at + 4);
    const size = wav.readUInt32LE(at + 4);
    if (id === "data") return Math.round((size / 2 / sampleRate) * 1000);
    at += 8 + size + (size % 2);
  }
  throw new Error("no data chunk in the converted WAV");
}

async function fetchRows(preset: Preset, offset: number, length: number): Promise<Row[]> {
  const rows: Row[] = [];
  for (let at = offset; at < offset + length; at += PAGE) {
    const params = new URLSearchParams({
      dataset: preset.dataset,
      config: preset.config,
      split: preset.split,
      offset: String(at),
      length: String(Math.min(PAGE, offset + length - at)),
    });
    const response = await fetch(`${API}?${params}`, { headers: authHeaders(preset) });
    if (!response.ok) {
      throw new Error(
        `${API} answered ${response.status}: ${(await response.text()).slice(0, 300)}`,
      );
    }
    const body = (await response.json()) as { rows?: Row[] };
    const page = body.rows ?? [];
    rows.push(...page);
    if (page.length === 0) break;
  }
  return rows;
}

/** The first audio asset of a row: `[{ src, type }]` in the `/rows` payload. */
function audioUrl(row: Row, preset: Preset): string {
  const cell = row.row[preset.audioColumn];
  const first = Array.isArray(cell) ? (cell[0] as { src?: unknown } | undefined) : undefined;
  if (typeof first?.src !== "string") {
    throw new Error(`row ${row.row_idx} has no audio URL in column "${preset.audioColumn}"`);
  }
  return first.src;
}

/** `…/cached-assets/<dataset>/--/<revision>/--/…`: the revision the asset was cut from. */
function revisionOf(url: string): string | null {
  return /\/--\/([0-9a-f]{40})\/--\//.exec(url)?.[1] ?? null;
}

const [presetName, outDir] = process.argv.slice(2);
const limitAt = process.argv.indexOf("--limit");
const limit = limitAt === -1 ? 50 : Number(process.argv[limitAt + 1]);
const offsetAt = process.argv.indexOf("--offset");
const offset = offsetAt === -1 ? 0 : Number(process.argv[offsetAt + 1]);
const preset = presetName ? PRESETS[presetName] : undefined;
if (!preset || !outDir || !Number.isInteger(limit) || limit <= 0) {
  console.error(
    `usage: bun tools/stt-bench/prepare-hf.ts <${Object.keys(PRESETS).join("|")}> <out-dir> [--limit N] [--offset N]`,
  );
  process.exit(2);
}

mkdirSync(outDir, { recursive: true });
const scratch = join(tmpdir(), `stt-bench-hf-${process.pid}`);
mkdirSync(scratch, { recursive: true });

const rows = await fetchRows(preset, offset, limit);
const revisions = new Set<string>();
const segments: Array<Record<string, unknown>> = [];
const references: string[] = [];
for (const [i, row] of rows.entries()) {
  const reference = row.row[preset.textColumn];
  if (typeof reference !== "string" || reference.trim().length === 0) continue;
  const url = audioUrl(row, preset);
  const revision = revisionOf(url);
  if (revision) revisions.add(revision);
  const response = await fetch(url, {
    headers: isHuggingFaceHost(url) ? authHeaders(preset) : {},
  });
  if (!response.ok) throw new Error(`audio for row ${row.row_idx} answered ${response.status}`);
  const source = join(scratch, `${row.row_idx}`);
  writeFileSync(source, Buffer.from(await response.arrayBuffer()));
  const file = `${String(segments.length).padStart(4, "0")}.wav`;
  execFileSync("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-i",
    source,
    "-ac",
    "1",
    "-ar",
    "16000",
    "-c:a",
    "pcm_s16le",
    join(outDir, file),
  ]);
  const durationMs = wavDurationMs(readFileSync(join(outDir, file)), 16000);
  segments.push({
    file,
    id: String(row.row_idx),
    startMs: i * 1000,
    endMs: i * 1000 + durationMs,
    durationMs,
    endReason: presetName,
  });
  references.push(reference.trim().replace(/\s+/g, " "));
}

const corpus = `hf:${preset.dataset}/${preset.config}/${preset.split}`;
writeFileSync(
  join(outDir, "index.json"),
  `${JSON.stringify({ source: corpus, sampleRate: 16000, segments }, null, 2)}\n`,
);
writeFileSync(join(outDir, "reference.txt"), `${references.join("\n")}\n`);
const manifest = writeManifest(outDir, {
  corpus,
  selection: {
    offset,
    limit,
    revisions: [...revisions],
    license: preset.license,
    via: "datasets-server /rows",
  },
});
console.log(
  JSON.stringify({
    preset: presetName,
    corpus,
    revisions: [...revisions],
    prepared: segments.length,
    outDir,
    corpusDigest: manifest.corpusDigest,
  }),
);
