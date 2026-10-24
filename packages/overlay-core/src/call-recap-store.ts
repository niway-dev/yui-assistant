/**
 * The call recap's files (ADR-0082): one JSON file per version under
 * `sessions/<id>/recaps/`, written atomically (temp file + rename), never
 * overwritten. The newest version and the run's state live on
 * `session.json` (`SessionMetadata.recap`); the folder is the history the
 * version picker reads.
 */
import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  CallRecapFileSchema,
  initialCallRecapState,
  type CallRecapFile,
  type CallRecapState,
} from "./call-recap";
import { sessionDir, type SessionMetadata } from "./session-store";

export const CALL_RECAP_DIR_NAME = "recaps";

export function callRecapFilename(version: number): string {
  return `v${version}.json`;
}

const VERSION_FILE = /^v([1-9]\d*)\.json$/;

function recapsDir(sessionsRoot: string, sessionId: string): string {
  return join(sessionDir(sessionsRoot, sessionId), CALL_RECAP_DIR_NAME);
}

/** The recap state on a session record; absent (an older session) reads as `not-started`. */
export function callRecapStateOf(metadata: Pick<SessionMetadata, "recap">): CallRecapState {
  return metadata.recap ?? initialCallRecapState();
}

/**
 * The parts a recap covers. Phase 4 adds `parts` to the session record; until
 * then a call is one stretch, recorded as `[0]`. Read defensively so a record
 * from either side of that change works.
 */
export function coveredParts(metadata: object): number[] {
  const parts = (metadata as { parts?: unknown }).parts;
  if (!Array.isArray(parts) || parts.length === 0) return [0];
  const indexes = parts
    .map((part) => (part as { index?: unknown } | null)?.index)
    .filter((index): index is number => typeof index === "number" && Number.isInteger(index));
  return indexes.length > 0 ? indexes : [0];
}

/** Every version on disk, ascending. Empty when the call has none. */
export async function listCallRecapVersions(
  sessionsRoot: string,
  sessionId: string,
): Promise<number[]> {
  let names: string[];
  try {
    names = await readdir(recapsDir(sessionsRoot, sessionId));
  } catch {
    return [];
  }
  return names
    .map((name) => VERSION_FILE.exec(name)?.[1])
    .filter((value): value is string => value !== undefined)
    .map(Number)
    .sort((a, b) => a - b);
}

/** One version, validated; `null` when it is missing, torn or not a recap. */
export async function readCallRecapVersion(
  sessionsRoot: string,
  sessionId: string,
  version: number,
): Promise<CallRecapFile | null> {
  if (!Number.isInteger(version) || version < 1) return null;
  let raw: string;
  try {
    raw = await readFile(
      join(recapsDir(sessionsRoot, sessionId), callRecapFilename(version)),
      "utf8",
    );
  } catch {
    return null;
  }
  try {
    const parsed = CallRecapFileSchema.safeParse(JSON.parse(raw));
    if (!parsed.success || parsed.data.version !== version) return null;
    return parsed.data as CallRecapFile;
  } catch {
    return null;
  }
}

/** The version after the newest one on disk or on record, whichever is higher. */
export async function nextCallRecapVersion(
  sessionsRoot: string,
  sessionId: string,
  state: CallRecapState,
): Promise<number> {
  const versions = await listCallRecapVersions(sessionsRoot, sessionId);
  return Math.max(state.latestVersion, versions[versions.length - 1] ?? 0) + 1;
}

/** Writes a new version; refuses to overwrite one that exists. */
export async function writeCallRecapVersion(
  sessionsRoot: string,
  sessionId: string,
  recap: CallRecapFile,
): Promise<void> {
  const dir = recapsDir(sessionsRoot, sessionId);
  await mkdir(dir, { recursive: true });
  const target = join(dir, callRecapFilename(recap.version));
  if ((await listCallRecapVersions(sessionsRoot, sessionId)).includes(recap.version)) {
    throw new Error(`call-recap: version ${recap.version} already exists for ${sessionId}`);
  }
  const tmp = `${target}.tmp-${randomBytes(6).toString("hex")}`;
  try {
    await writeFile(tmp, `${JSON.stringify(recap, null, 2)}\n`, "utf8");
    await rename(tmp, target);
  } catch (error) {
    await rm(tmp, { force: true });
    throw error;
  }
}
