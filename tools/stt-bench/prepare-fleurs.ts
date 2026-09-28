/**
 * Turns a FLEURS language's test split into the same segment layout every
 * runner reads, and — its reason for existing — selects **the same sentences
 * across two languages**.
 *
 * Why FLEURS: LibriSpeech answers "which engine hears English words better"
 * and cannot answer anything about Spanish, which is the whole reason ADR-0022
 * adopted the v3 checkpoint. FLEURS is parallel: every sentence id is the same
 * sentence in all 102 languages, so `--pair-with` produces two corpora whose
 * WERs differ by the engine and the language, not by the content.
 *
 * `es_419` is Latin American Spanish, not Castilian — the relevant variety
 * here, and a different config from `es_es`.
 *
 * Its own bias, stated plainly: read speech from Wikipedia-style prose,
 * recorded by volunteers. It is not a meeting. It answers "does this engine
 * hear Spanish as well as it hears English", which is exactly the open
 * question, and nothing about crosstalk, overlap or code-switching — for
 * Spanglish no free corpus exists at all.
 *
 * Needs `ffmpeg` and `tar` on PATH.
 *
 * Run: bun tools/stt-bench/prepare-fleurs.ts <lang> <out-dir> [--limit N] [--pair-with <lang>]
 *   where <lang> is a FLEURS config name (es_419, en_us, …) whose
 *   `<lang>-test.tar.gz` and `<lang>-test.tsv` are already in the cache
 *   directory (`fetch-corpus.sh fleurs <lang>`).
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeManifest } from "./manifest";

interface Utterance {
  /** FLEURS sentence id — the same number is the same sentence in every language. */
  id: string;
  wav: string;
  reference: string;
}

const CACHE = process.env.STT_BENCH_DIR
  ? join(process.env.STT_BENCH_DIR, "fleurs")
  : join(process.cwd(), ".stt-bench", "fleurs");

/**
 * Column 2 is the file name and column 3 the transcript with its original
 * punctuation and accents. Column 4 is FLEURS' own lowercased, punctuation-
 * stripped form; `score.ts` normalizes both sides itself, so the raw column is
 * the honest reference — it keeps "¿cierto?" a question.
 *
 * A sentence id appears once per speaker who read it. Only the first is taken:
 * three recordings of one sentence would weight that sentence triple and,
 * worse, make the parallel selection ambiguous.
 */
function readTsv(lang: string): Map<string, Utterance> {
  const tsv = join(CACHE, `${lang}-test.tsv`);
  if (!existsSync(tsv)) {
    throw new Error(`missing ${tsv} — run: tools/stt-bench/fetch-corpus.sh fleurs ${lang}`);
  }
  const byId = new Map<string, Utterance>();
  for (const line of readFileSync(tsv, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const columns = line.split("\t");
    const [id, file, reference] = columns;
    if (!id || !file || !reference) continue;
    if (byId.has(id)) continue;
    byId.set(id, { id, wav: file, reference });
  }
  return byId;
}

function extract(lang: string, wanted: Set<string>): string {
  const archive = join(CACHE, `${lang}-test.tar.gz`);
  if (!existsSync(archive)) {
    throw new Error(`missing ${archive} — run: tools/stt-bench/fetch-corpus.sh fleurs ${lang}`);
  }
  const into = mkdtempSync(join(tmpdir(), `fleurs-${lang}-`));
  // The archive holds one flat `test/` directory; extracting only the wanted
  // files keeps a 582 MB Spanish archive from unpacking in full for 300 clips.
  const members = [...wanted].map((name) => `test/${name}`);
  execFileSync("tar", ["xzf", archive, "-C", into, ...members], { stdio: "pipe" });
  return into;
}

const [lang, outDir] = process.argv.slice(2);
const limitAt = process.argv.indexOf("--limit");
const limit = limitAt === -1 ? Infinity : Number(process.argv[limitAt + 1]);
const pairAt = process.argv.indexOf("--pair-with");
const pairWith = pairAt === -1 ? null : (process.argv[pairAt + 1] ?? null);
if (!lang || !outDir) {
  console.error(
    "usage: bun tools/stt-bench/prepare-fleurs.ts <lang> <out-dir> [--limit N] [--pair-with <lang>]",
  );
  process.exit(2);
}

const own = readTsv(lang);
// Sorting by id makes the selection depend only on the data, never on the
// order a TSV happened to be written in.
let ids = [...own.keys()].sort((a, b) => Number(a) - Number(b));
if (pairWith) {
  // The intersection, so both corpora hold the same sentences. Reported below:
  // a language pair that shares few sentences would make the comparison a
  // different measurement than it looks like.
  const other = readTsv(pairWith);
  ids = ids.filter((id) => other.has(id));
}
// Every Nth rather than the first N: FLEURS ids run in document order, so the
// head would be a handful of topics read by a handful of speakers.
const stride = Math.max(1, Math.floor(ids.length / Math.min(limit, ids.length)));
const chosen = ids.filter((_, i) => i % stride === 0).slice(0, limit);

mkdirSync(outDir, { recursive: true });
const wanted = new Set(chosen.map((id) => own.get(id)!.wav));
const extracted = extract(lang, wanted);
try {
  const segments = chosen.map((id, i) => {
    const utterance = own.get(id)!;
    const file = `${String(i).padStart(4, "0")}.wav`;
    execFileSync("ffmpeg", [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-i",
      join(extracted, "test", utterance.wav),
      "-ac",
      "1",
      "-ar",
      "16000",
      "-c:a",
      "pcm_s16le",
      join(outDir, file),
    ]);
    return { file, id, startMs: i * 1000, endMs: 0, durationMs: 0, endReason: "fleurs" };
  });

  writeFileSync(
    join(outDir, "index.json"),
    `${JSON.stringify({ source: `fleurs:${lang}/test`, sampleRate: 16000, segments }, null, 2)}\n`,
  );
  writeFileSync(
    join(outDir, "reference.txt"),
    `${chosen.map((id) => own.get(id)!.reference).join("\n")}\n`,
  );
  const manifest = writeManifest(outDir, {
    corpus: `fleurs:${lang}/test`,
    selection: { stride, limit: Number.isFinite(limit) ? limit : null, pairWith },
  });
  console.log(
    JSON.stringify({
      language: lang,
      pairedWith: pairWith,
      candidates: ids.length,
      prepared: segments.length,
      stride,
      outDir,
      corpusDigest: manifest.corpusDigest,
    }),
  );
} finally {
  rmSync(extracted, { recursive: true, force: true });
}
