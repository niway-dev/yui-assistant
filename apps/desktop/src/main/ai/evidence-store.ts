/**
 * The immutable evidence snapshot behind a later explanation (spec
 * 2026-09-11 §5.2): what a completed ask actually sent to the provider,
 * captured at the moment it was sent.
 *
 * This is deliberately a snapshot of *strings*, not a recipe for rebuilding
 * them: the profile, the transcript and the screen all keep changing after
 * the ask completes, so only the exact system prompt and user text the
 * provider received make a later "explain" faithful to what actually
 * happened. `runAsk` (`ask-session.ts`) is the only writer.
 */

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AskAction } from "@shared/types/ask";

export interface AskEvidenceSnapshot {
  version: 1;
  askId: string;
  /** Recorded for diagnostics — a person reading a snapshot by hand — not read back by `runExplain`; the replay does not brand itself by the original action. */
  action: AskAction;
  modelId: string;
  /** The assembled system prompt exactly as sent — `assemblePayload`'s `stablePrefix`. */
  systemPrompt: string;
  /** The assembled user text exactly as sent — `assemblePayload`'s `volatileSuffix`. */
  volatileSuffix: string;
  imageRef: string | null;
  toolResults: { toolName: string; input: unknown; output: unknown }[];
  /** Recorded for diagnostics only — not read back by `runExplain`. Do not assume the replay honours this locale: it is already baked into `systemPrompt` above, so a later locale change here would be misleading if anyone made it drive behavior. */
  locale: string;
}

export const EVIDENCE_DIR_NAME = "evidence";

/** A plain token: no path separators, no `..`, nothing that could escape `evidence/` when joined into a path. */
const ASK_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function evidenceRefFor(askId: string): string {
  return `${EVIDENCE_DIR_NAME}/${askId}.json`;
}

/** Writes the snapshot atomically: a temp file, then a rename, so a reader never sees a partially-written file. */
export async function writeEvidence(
  sessionDir: string,
  snapshot: AskEvidenceSnapshot,
): Promise<void> {
  if (!ASK_ID_PATTERN.test(snapshot.askId)) {
    throw new Error(`evidence-store: invalid askId ${snapshot.askId}`);
  }
  const dir = join(sessionDir, EVIDENCE_DIR_NAME);
  await mkdir(dir, { recursive: true });
  const finalPath = join(dir, `${snapshot.askId}.json`);
  const tmpPath = `${finalPath}.tmp`;
  await writeFile(tmpPath, JSON.stringify(snapshot), "utf8");
  await rename(tmpPath, finalPath);
}

/** Reads a snapshot back; `null` for anything missing, unparseable, or not a plain askId token — never throws. */
export async function readEvidence(
  sessionDir: string,
  askId: string,
): Promise<AskEvidenceSnapshot | null> {
  if (!ASK_ID_PATTERN.test(askId)) return null;
  try {
    const raw = await readFile(join(sessionDir, EVIDENCE_DIR_NAME, `${askId}.json`), "utf8");
    const parsed = JSON.parse(raw) as Partial<AskEvidenceSnapshot>;
    if (
      parsed.version !== 1 ||
      typeof parsed.systemPrompt !== "string" ||
      typeof parsed.volatileSuffix !== "string"
    ) {
      return null;
    }
    return parsed as AskEvidenceSnapshot;
  } catch {
    return null;
  }
}
