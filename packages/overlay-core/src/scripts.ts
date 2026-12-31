/**
 * Scripts: app-wide Markdown documents the person reads during a session
 * (ADR-0090). One `.md` file per script in a single folder the caller injects
 * (`<userData>/scripts` in the desktop app), next to `profiles/` and never
 * inside one, because a script belongs to no profile.
 *
 * **Nothing here is ever read for the model.** No prompt, payload, recap,
 * digest or tool imports this module; the import-boundary tests in this
 * package and in `apps/desktop` keep it so. Reference material stays in a
 * profile's `context/*.md` (`profile.ts`).
 *
 * Writes go through the same atomic, revisioned primitive as profile notes
 * (`atomic-file.ts`): an edit names the revision it last read and is refused
 * when the file changed on disk since.
 *
 * Recency ("most recently used first") lives in one small hidden index,
 * `.recent.json`, mapping a filename to the epoch ms it was last opened,
 * created or edited. A file's mtime cannot carry it (reading a script is a
 * use but must not rewrite the file), and frontmatter would rewrite the
 * person's own document, and bump its revision, on every glance. A script
 * missing from the index (dropped in by hand) falls back to its mtime.
 */

import { readdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { readRevisioned, RevisionMismatchError, writeAtomicRevisioned } from "./atomic-file";
import { isValidNoteFilename } from "./profile";

export const SCRIPTS_DIRNAME = "scripts";
/** Hidden, and not `.md`, so it can never be listed or addressed as a script. */
export const SCRIPTS_RECENCY_FILENAME = ".recent.json";
/** Characters kept from a title before the suffix and `.md` are added. */
export const SCRIPT_TITLE_MAX_LENGTH = 100;

export interface Script {
  /** `<title>.md`; the id every call takes. One path segment, never a path. */
  filename: string;
  /** The filename without `.md`. */
  title: string;
  content: string;
  revision: string;
  /** Epoch ms of the last open, create or edit; the file's mtime when never recorded. */
  lastUsedAt: number;
}

export class ScriptNotFoundError extends Error {
  constructor(public readonly filename: string) {
    super(`scripts.ts: no script named ${filename}`);
    this.name = "ScriptNotFoundError";
  }
}

/**
 * One path segment ending in `.md`, no leading dot, no separators or control
 * characters: the same rule as a profile note (`isValidNoteFilename`), so an
 * accepted name can never leave the scripts folder.
 */
export function isValidScriptFilename(value: unknown): value is string {
  return typeof value === "string" && isValidNoteFilename(value);
}

/* eslint-disable no-control-regex -- control characters are exactly what is being replaced */
const FORBIDDEN_IN_FILENAME = /[/\\:*?"<>|\u0000-\u001f]/gu;
/* eslint-enable no-control-regex */

/**
 * The filename base a title becomes: characters a filename cannot hold turn
 * into `-` (so "14:05" reads "14-05"), whitespace collapses, leading dots go
 * (no hidden files), a typed `.md` is dropped, and the length is capped.
 * Empty when nothing usable is left; callers reject that.
 */
export function scriptTitleToBase(title: string): string {
  let base = title
    .replace(FORBIDDEN_IN_FILENAME, "-")
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/^[.\s]+/u, "");
  if (base.toLowerCase().endsWith(".md")) base = base.slice(0, -3);
  return Array.from(base.trim()).slice(0, SCRIPT_TITLE_MAX_LENGTH).join("").trim();
}

function titleOf(filename: string): string {
  return filename.slice(0, -".md".length);
}

function assertValidFilename(filename: unknown): asserts filename is string {
  if (!isValidScriptFilename(filename)) {
    throw new Error(`scripts.ts: invalid script filename ${JSON.stringify(filename)}`);
  }
}

function baseFromTitle(title: string): string {
  const base = scriptTitleToBase(title);
  if (base === "") throw new Error("scripts.ts: a script needs a title with a usable character");
  return base;
}

function isEnoent(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: unknown }).code === "ENOENT"
  );
}

async function listFilenames(root: string): Promise<string[]> {
  try {
    return (await readdir(root)).filter(isValidScriptFilename).sort();
  } catch (error) {
    if (isEnoent(error)) return [];
    throw error;
  }
}

/**
 * `<base>.md`, else `<base> (2).md`, `<base> (3).md`… — the first name no
 * other script holds. Compared without case, because on macOS `Intro.md` and
 * `intro.md` are the same file. `except` is the script being renamed, which
 * does not block its own new name.
 */
async function freeFilename(root: string, base: string, except?: string): Promise<string> {
  const taken = new Set(
    (await listFilenames(root)).filter((name) => name !== except).map((name) => name.toLowerCase()),
  );
  for (let n = 1; ; n += 1) {
    const candidate = n === 1 ? `${base}.md` : `${base} (${n}).md`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

// ---- recency index ---------------------------------------------------------

type Recency = Record<string, number>;

function parseRecency(content: string): Recency {
  try {
    const parsed = JSON.parse(content) as { lastUsedAt?: unknown };
    const raw = parsed?.lastUsedAt;
    if (typeof raw !== "object" || raw === null) return {};
    const out: Recency = {};
    for (const [filename, at] of Object.entries(raw)) {
      if (isValidScriptFilename(filename) && typeof at === "number" && Number.isFinite(at)) {
        out[filename] = at;
      }
    }
    return out;
  } catch {
    return {};
  }
}

async function readRecency(root: string): Promise<Recency> {
  const read = await readRevisioned(join(root, SCRIPTS_RECENCY_FILENAME));
  return read ? parseRecency(read.content) : {};
}

/** Read-modify-write of the index. Only ever called inside {@link withLock}. */
async function updateRecency(root: string, change: (recency: Recency) => void): Promise<void> {
  const path = join(root, SCRIPTS_RECENCY_FILENAME);
  const read = await readRevisioned(path);
  const recency = read ? parseRecency(read.content) : {};
  change(recency);
  await writeAtomicRevisioned(
    path,
    `${JSON.stringify({ version: 1, lastUsedAt: recency }, null, 2)}\n`,
    read?.revision ?? null,
  );
}

// Every mutation touches the index and may pick a free name, so mutations on
// one folder run one at a time. Main is the only writer besides a person's own
// editor; this closes the races between its own concurrent IPC calls.
const locks = new Map<string, Promise<unknown>>();

function withLock<T>(root: string, run: () => Promise<T>): Promise<T> {
  const previous = locks.get(root) ?? Promise.resolve();
  const next = previous.then(run, run);
  locks.set(
    root,
    next.catch(() => undefined),
  );
  return next;
}

/**
 * Runs `run` under the same per-folder serialization lock every mutating
 * scripts call uses. Exported for coordinated writers (the sync adapter),
 * never for the model path (ADR-0090).
 */
export function withScriptsLock<T>(root: string, run: () => Promise<T>): Promise<T> {
  return withLock(root, run);
}

// ---- reads -----------------------------------------------------------------

async function readWithRecency(
  root: string,
  filename: string,
  recency: Recency,
): Promise<Script | null> {
  const path = join(root, filename);
  const read = await readRevisioned(path);
  if (!read) return null;
  let lastUsedAt = recency[filename];
  if (lastUsedAt === undefined) {
    try {
      lastUsedAt = (await stat(path)).mtimeMs;
    } catch {
      lastUsedAt = 0;
    }
  }
  return {
    filename,
    title: titleOf(filename),
    content: read.content,
    revision: read.revision,
    lastUsedAt,
  };
}

/** Every script, most recently used first; ties by title. `[]` when the folder does not exist. */
export async function listScripts(root: string): Promise<Script[]> {
  const [filenames, recency] = await Promise.all([listFilenames(root), readRecency(root)]);
  const scripts: Script[] = [];
  for (const filename of filenames) {
    const script = await readWithRecency(root, filename, recency);
    if (script) scripts.push(script);
  }
  return scripts.sort((a, b) => b.lastUsedAt - a.lastUsedAt || a.title.localeCompare(b.title));
}

export async function readScript(root: string, filename: string): Promise<Script | null> {
  assertValidFilename(filename);
  return readWithRecency(root, filename, await readRecency(root));
}

// ---- writes ----------------------------------------------------------------

export interface CreateScriptInput {
  title: string;
  content: string;
  /** Epoch ms recorded as its last use. Defaults to `Date.now()`. */
  now?: number;
}

/** Writes `<title>.md`, suffixing ` (2)`, ` (3)`… when the name is taken. Never overwrites. */
export async function createScript(root: string, input: CreateScriptInput): Promise<Script> {
  const base = baseFromTitle(input.title);
  const now = input.now ?? Date.now();
  return withLock(root, async () => {
    const filename = await freeFilename(root, base);
    const { revision } = await writeAtomicRevisioned(join(root, filename), input.content, null);
    await updateRecency(root, (recency) => {
      recency[filename] = now;
    });
    return {
      filename,
      title: titleOf(filename),
      content: input.content,
      revision,
      lastUsedAt: now,
    };
  });
}

export interface UpdateScriptInput {
  /** The script being edited. */
  filename: string;
  /** Its new title; a different one renames the file (suffixed when taken). */
  title: string;
  content: string;
  /** The revision the editor last read. A mismatch rejects with {@link RevisionMismatchError}. */
  expectedRevision: string | null;
  now?: number;
}

/**
 * Rewrites a script's text and, when the title changed, renames its file.
 * The revision check runs before anything moves, so a hand edit on disk is
 * never lost to a stale editor; the recency entry follows the rename.
 */
export async function updateScript(root: string, input: UpdateScriptInput): Promise<Script> {
  assertValidFilename(input.filename);
  const base = baseFromTitle(input.title);
  const now = input.now ?? Date.now();
  return withLock(root, async () => {
    const from = input.filename;
    const fromPath = join(root, from);
    const current = await readRevisioned(fromPath);
    if (!current) throw new ScriptNotFoundError(from);
    if (current.revision !== input.expectedRevision) {
      throw new RevisionMismatchError(
        fromPath,
        input.expectedRevision,
        current.revision,
        current.content,
      );
    }

    const { revision } = await writeAtomicRevisioned(fromPath, input.content, current.revision);
    const to = `${base}.md` === from ? from : await freeFilename(root, base, from);
    if (to !== from) await rename(fromPath, join(root, to));

    await updateRecency(root, (recency) => {
      delete recency[from];
      recency[to] = now;
    });
    return { filename: to, title: titleOf(to), content: input.content, revision, lastUsedAt: now };
  });
}

/** Removes the file and its recency entry. Ask the person first: `confirmed` must be `true`. */
export async function deleteScript(
  root: string,
  filename: string,
  options: { confirmed: boolean },
): Promise<void> {
  if (!options.confirmed) {
    throw new Error("scripts.ts: deleteScript requires explicit confirmation (confirmed: true)");
  }
  assertValidFilename(filename);
  return withLock(root, async () => {
    try {
      await rm(join(root, filename));
    } catch (error) {
      if (isEnoent(error)) throw new ScriptNotFoundError(filename);
      throw error;
    }
    await updateRecency(root, (recency) => {
      delete recency[filename];
    });
  });
}

/** Records that the person opened this script now; it moves to the top of the list. */
export async function markScriptUsed(root: string, filename: string, now?: number): Promise<void> {
  assertValidFilename(filename);
  const at = now ?? Date.now();
  return withLock(root, async () => {
    if (!(await readRevisioned(join(root, filename)))) throw new ScriptNotFoundError(filename);
    await updateRecency(root, (recency) => {
      recency[filename] = at;
    });
  });
}
