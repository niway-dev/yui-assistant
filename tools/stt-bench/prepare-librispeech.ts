/**
 * Turns a LibriSpeech directory into the same segment layout `segment.ts`
 * produces, so both engine runners read it unchanged.
 *
 * Why LibriSpeech: the owner's own fixture is one voice reading a script, and
 * a misread costs both engines equally but still hides small differences.
 * `test-clean` is 2,620 utterances from 40 native speakers with exact
 * reference transcripts, and it is the set these models publish numbers
 * against, so our measurement can be compared with the vendor's claim.
 *
 * Its own bias, stated plainly: read audiobook speech in a quiet room. It is
 * the opposite of a meeting — no crosstalk, no room noise, no accents outside
 * its 40 speakers. It answers "which engine hears words better", not "which
 * engine survives a call".
 *
 * Needs `ffmpeg` on PATH: LibriSpeech ships FLAC, and every runner takes
 * 16 kHz mono 16-bit WAV.
 *
 * Fetch the corpus with `tools/stt-bench/fetch-corpus.sh librispeech` first: it
 * verifies the archive against a pinned hash, which a manual `curl` cannot.
 *
 * Run: `bun tools/stt-bench/prepare-librispeech.ts <LibriSpeech/test-clean> <out-dir> [--limit N]`
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeManifest } from "./manifest";

interface Utterance {
  id: string;
  flac: string;
  reference: string;
}

function collect(root: string): Utterance[] {
  const found: Utterance[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir).sort()) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) {
        walk(path);
      } else if (entry.endsWith(".trans.txt")) {
        for (const line of readFileSync(path, "utf8").split("\n")) {
          const space = line.indexOf(" ");
          if (space === -1) continue;
          const id = line.slice(0, space);
          found.push({
            id,
            flac: join(dir, `${id}.flac`),
            reference: line.slice(space + 1).trim(),
          });
        }
      }
    }
  };
  walk(root);
  return found;
}

const [root, outDir] = process.argv.slice(2);
const limitIndex = process.argv.indexOf("--limit");
const limit = limitIndex === -1 ? Infinity : Number(process.argv[limitIndex + 1]);
if (!root || !outDir) {
  console.error(
    "usage: bun tools/stt-bench/prepare-librispeech.ts <test-clean-dir> <out-dir> [--limit N]",
  );
  process.exit(2);
}

// Every Nth utterance rather than the first N: taking the head would sample a
// handful of speakers, and speaker variety is the whole reason for this set.
const all = collect(root);
const stride = Math.max(1, Math.floor(all.length / Math.min(limit, all.length)));
const chosen = all.filter((_, i) => i % stride === 0).slice(0, limit);

mkdirSync(outDir, { recursive: true });
const segments = chosen.map((utterance, i) => {
  const file = `${String(i).padStart(4, "0")}.wav`;
  execFileSync("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-i",
    utterance.flac,
    "-ac",
    "1",
    "-ar",
    "16000",
    "-c:a",
    "pcm_s16le",
    join(outDir, file),
  ]);
  return { file, id: utterance.id, startMs: i * 1000, endMs: 0, durationMs: 0, endReason: "flac" };
});

writeFileSync(
  join(outDir, "index.json"),
  `${JSON.stringify({ source: root, sampleRate: 16000, segments }, null, 2)}\n`,
);
writeFileSync(join(outDir, "reference.txt"), `${chosen.map((u) => u.reference).join("\n")}\n`);
const manifest = writeManifest(outDir, {
  corpus: "librispeech:test-clean",
  selection: { stride, limit: Number.isFinite(limit) ? limit : null },
});
console.log(
  JSON.stringify({
    available: all.length,
    prepared: segments.length,
    outDir,
    stride,
    corpusDigest: manifest.corpusDigest,
  }),
);
