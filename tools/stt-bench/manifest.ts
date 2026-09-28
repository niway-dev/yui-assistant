/**
 * A prepared corpus's fingerprint, so a measurement can be checked rather than
 * merely repeated.
 *
 * The audio is never committed (`fixtures/.gitignore`), and it does not need to
 * be: LibriSpeech and FLEURS are reproducible from their publishers and the
 * noise clips from a seed. What was missing is the proof that a rebuild
 * produced the *same* corpus — without it, "v3 scores 2.45%" is a number
 * nobody can contest, because nobody can confirm which 300 clips produced it.
 *
 * `corpusDigest` is the single value worth quoting in an ADR: a SHA-256 over
 * every segment's name and hash, in order. Two machines that print the same
 * digest measured the same audio. A digest that moves when nothing was meant to
 * change means the upstream corpus, ffmpeg, or the selection moved.
 *
 * ~24 KB for 300 segments, against 68 MB of WAVs and a 336 MB archive.
 *
 * Verify a corpus someone else prepared:
 *   bun tools/stt-bench/manifest.ts .stt-bench/fleurs-es
 * Exits non-zero and names what moved, so it can gate a run.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface CorpusManifest {
  corpus: string;
  /** How the subset was chosen, so the same subset can be asked for again. */
  selection: Record<string, unknown>;
  segmentCount: number;
  /**
   * SHA-256 of `reference.txt` — a corpus whose audio matches but whose
   * reference drifted is a silent scoring error. `null` for a fixture with no
   * reference at all: in the noise clips every word an engine produces is
   * invented, so there is nothing to score against.
   */
  referenceSha256: string | null;
  corpusDigest: string;
  segments: Array<{ file: string; bytes: number; sha256: string }>;
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function buildManifest(
  outDir: string,
  meta: { corpus: string; selection: Record<string, unknown> },
): CorpusManifest {
  const index = JSON.parse(readFileSync(join(outDir, "index.json"), "utf8")) as {
    segments: Array<{ file: string }>;
  };
  const segments = index.segments.map((segment) => {
    const bytes = readFileSync(join(outDir, segment.file));
    return { file: segment.file, bytes: bytes.byteLength, sha256: sha256(bytes) };
  });
  const referencePath = join(outDir, "reference.txt");
  const reference = existsSync(referencePath) ? readFileSync(referencePath) : null;
  // Names as well as hashes: two corpora holding the same clips in a different
  // order score against different reference lines, so order is part of identity.
  const digest = createHash("sha256");
  for (const segment of segments) digest.update(`${segment.file}:${segment.sha256}\n`);
  digest.update(`reference:${reference ? sha256(reference) : "none"}\n`);
  return {
    corpus: meta.corpus,
    selection: meta.selection,
    segmentCount: segments.length,
    referenceSha256: reference ? sha256(reference) : null,
    corpusDigest: digest.digest("hex"),
    segments,
  };
}

export function writeManifest(
  outDir: string,
  meta: { corpus: string; selection: Record<string, unknown> },
): CorpusManifest {
  const manifest = buildManifest(outDir, meta);
  writeFileSync(join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

/** Re-hashes a prepared corpus and reports what moved — the check a second machine runs. */
export function verifyManifest(outDir: string): {
  ok: boolean;
  expected: string;
  actual: string;
  changed: string[];
} {
  const stored = JSON.parse(readFileSync(join(outDir, "manifest.json"), "utf8")) as CorpusManifest;
  const actual = buildManifest(outDir, { corpus: stored.corpus, selection: stored.selection });
  const byFile = new Map(stored.segments.map((s) => [s.file, s.sha256]));
  const changed: string[] = [];
  for (const segment of actual.segments) {
    if (byFile.get(segment.file) !== segment.sha256) changed.push(segment.file);
  }
  if (actual.referenceSha256 !== stored.referenceSha256) changed.push("reference.txt");
  return {
    ok: actual.corpusDigest === stored.corpusDigest,
    expected: stored.corpusDigest,
    actual: actual.corpusDigest,
    changed,
  };
}

if (import.meta.main) {
  const [dir] = process.argv.slice(2);
  if (!dir) {
    console.error("usage: bun tools/stt-bench/manifest.ts <prepared-corpus-dir>");
    process.exit(2);
  }
  const result = verifyManifest(dir);
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) {
    console.error(
      `\n${dir} does not match its manifest. ${result.changed.length} file(s) moved. ` +
        "Any number measured against it is not the number this manifest describes.",
    );
    process.exit(1);
  }
}
