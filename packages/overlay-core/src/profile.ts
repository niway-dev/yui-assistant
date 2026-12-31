/**
 * A profile is a folder of markdown; the folder is the source of truth
 * (D7, revised by D30 — the app gained an editor, the on-disk contract did
 * not change). This module is the one place that reads or writes that
 * folder — every write goes through {@link writeAtomicRevisioned}
 * (`atomic-file.ts`), and every id this module accepts is a `slug` or a note
 * `filename`, never a caller-supplied filesystem path (the main-process IPC
 * boundary in `apps/desktop` is expected to pass exactly these, per D30:
 * "The IPC boundary accepts ids, never file paths, and validates containment
 * below `profiles/`" — this module is the second, authoritative layer of
 * that same rule, independent of whatever the IPC layer already checked).
 *
 * Folder shape, per `09-reimplementation-reference.md` §5:
 *
 * ```
 * <profilesRoot>/<slug>/
 *   profile.md       — frontmatter (name/confidential/model/icon) + instructions body
 *   checklist.md      — see checklist.ts
 *   history.md         — post-session digests accumulate here (Phase 9)
 *   context/*.md        — the user's own notes, CV, figures, decisions
 * ```
 *
 * **Slug immutability (D30):** the slug is derived from the name once, at
 * {@link createProfile} time, and never again. "Renaming" a profile is
 * {@link writeProfileDocument} with a new `name` — the `slug` parameter (and
 * therefore the folder path) never changes as a result of any write this
 * module performs. See `profile.test.ts`'s dedicated test.
 */

import { randomBytes } from "node:crypto";
import type { Dirent } from "node:fs";
import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { readRevisioned, writeAtomicRevisioned } from "./atomic-file";
import { BASE_INSTRUCTIONS } from "./base-instructions";
import { type ChecklistItem, parseChecklist, serializeChecklist } from "./checklist";
import { parseFrontmatter, serializeFrontmatter, type FrontmatterAudioSaving } from "./frontmatter";

/** `default` is the absence of the key, so a profile that never chose stays byte-identical on disk. */
function audioSavingFrontmatter(
  value: FrontmatterAudioSaving | undefined,
): { audioSaving: FrontmatterAudioSaving } | Record<string, never> {
  return value === "always" || value === "never" ? { audioSaving: value } : {};
}

export const PROFILE_DOCUMENT_FILENAME = "profile.md";
export const CHECKLIST_FILENAME = "checklist.md";
export const HISTORY_FILENAME = "history.md";
export const CONTEXT_DIRNAME = "context";

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// One path segment, `.md`-suffixed. listNotes() shows every `*.md` in
// context/, so this must accept every name a person can reasonably have there
// (uppercase, spaces, unicode) or those notes are listed but can never be
// saved. Traversal safety does not depend on the alphabet: the pattern forbids
// path separators, a leading dot (so no `.` / `..` / hidden names), and control
// characters, so an accepted name can never escape the context/ directory.
/* eslint-disable no-control-regex -- control characters are exactly what is being forbidden */
const NOTE_FILENAME_PATTERN = /^[^/\\:*?"<>|\u0000-\u001f.][^/\\:*?"<>|\u0000-\u001f]{0,120}\.md$/u;
/* eslint-enable no-control-regex */

export function isValidProfileSlug(value: string): boolean {
  return SLUG_PATTERN.test(value);
}

export function isValidNoteFilename(value: string): boolean {
  // `.md` alone is rejected: the first character class needs one char before it.
  return NOTE_FILENAME_PATTERN.test(value);
}

/** Lowercase, non-alphanumeric runs collapsed to a single `-`, leading/trailing `-` trimmed. Applied once, at creation — see the module doc. */
export function deriveProfileSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const profileLocks = new Map<string, Promise<unknown>>();

/**
 * Serializes multi-step profile-folder work against other writers in main
 * (the IPC handlers and the sync engine) without changing the pure store's
 * revision checks. Not re-entrant: the callback must not call another helper
 * that takes this same lock.
 */
export function withProfileLock<T>(profilesRoot: string, run: () => Promise<T>): Promise<T> {
  const previous = profileLocks.get(profilesRoot) ?? Promise.resolve();
  const next = previous.then(run, run);
  profileLocks.set(
    profilesRoot,
    next.catch(() => undefined),
  );
  return next;
}

function profileDir(profilesRoot: string, slug: string): string {
  if (!isValidProfileSlug(slug)) {
    throw new Error(`profile.ts: invalid profile slug: ${JSON.stringify(slug)}`);
  }
  return join(profilesRoot, slug);
}

function assertValidNoteFilename(filename: string): void {
  if (!isValidNoteFilename(filename)) {
    throw new Error(`profile.ts: invalid note filename: ${JSON.stringify(filename)}`);
  }
}

function isEnoent(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: unknown }).code === "ENOENT"
  );
}

export interface ProfileDocumentFields {
  name: string;
  confidential: boolean;
  /** `undefined` -> use whatever model Phase 8's provider layer defaults to. */
  model?: string;
  /** The glyph Home draws on the profile's card; `undefined` -> the renderer's default. Stored as written, never validated here. */
  icon?: string;
  /** Call-audio override: `always`/`never` beat the global switch; `undefined` or `default` follows it. Written to frontmatter only when `always` or `never`. */
  audioSaving?: FrontmatterAudioSaving;
  instructions: string;
  /** Hand-written frontmatter lines this app doesn't manage. Always pass through the value last read — omitting it silently discards those lines on the next write. */
  unknownFrontmatterLines: string[];
}

export interface RevisionedProfileDocument extends ProfileDocumentFields {
  slug: string;
  revision: string;
}

export interface ProfileSummary {
  slug: string;
  name: string;
  confidential: boolean;
  model?: string;
  icon?: string;
  /** How many notes `listNotes` would return for this profile (`context/*.md`). */
  noteCount: number;
  audioSaving: FrontmatterAudioSaving;
}

export interface ProfileNote {
  filename: string;
  content: string;
  revision: string;
}

export interface ProfileChecklistDocument {
  items: ChecklistItem[];
  revision: string | null;
}

export interface ProfileHistoryDocument {
  content: string;
  revision: string | null;
}

function profileDocumentPath(profilesRoot: string, slug: string): string {
  return join(profileDir(profilesRoot, slug), PROFILE_DOCUMENT_FILENAME);
}

export async function readProfileDocument(
  profilesRoot: string,
  slug: string,
): Promise<RevisionedProfileDocument | null> {
  const revisioned = await readRevisioned(profileDocumentPath(profilesRoot, slug));
  if (!revisioned) return null;

  const parsed = parseFrontmatter(revisioned.content);
  const { managed, unknownLines } = parsed.frontmatter;
  const model = managed.model && managed.model.trim().length > 0 ? managed.model : undefined;
  const icon = managed.icon && managed.icon.trim().length > 0 ? managed.icon.trim() : undefined;

  return {
    slug,
    name: managed.name && managed.name.length > 0 ? managed.name : slug,
    confidential: managed.confidential ?? false,
    model,
    icon,
    audioSaving: managed.audioSaving ?? "default",
    instructions: parsed.body,
    unknownFrontmatterLines: unknownLines,
    revision: revisioned.revision,
  };
}

/**
 * Writes `profile.md`. Never touches the folder's slug/path — see the module
 * doc's "Slug immutability" note. Callers editing an existing profile should
 * pass through `unknownFrontmatterLines` from their last read (see
 * {@link ProfileDocumentFields}); omitting it discards any hand-written
 * unmanaged keys.
 */
export async function writeProfileDocument(
  profilesRoot: string,
  slug: string,
  fields: ProfileDocumentFields,
  expectedRevision: string | null,
): Promise<{ revision: string }> {
  const trimmedName = fields.name.trim();
  if (trimmedName.length === 0) {
    throw new Error("profile.ts: writeProfileDocument requires a non-empty name");
  }

  const serialized = serializeFrontmatter({
    managed: {
      name: fields.name,
      confidential: fields.confidential,
      ...(fields.model && fields.model.trim().length > 0 ? { model: fields.model } : {}),
      ...(fields.icon && fields.icon.trim().length > 0 ? { icon: fields.icon.trim() } : {}),
      ...audioSavingFrontmatter(fields.audioSaving),
    },
    unknownLines: fields.unknownFrontmatterLines,
    body: fields.instructions,
  });

  return withProfileLock(profilesRoot, () =>
    writeAtomicRevisioned(profileDocumentPath(profilesRoot, slug), serialized, expectedRevision),
  );
}

export async function readChecklist(
  profilesRoot: string,
  slug: string,
): Promise<ProfileChecklistDocument> {
  const filePath = join(profileDir(profilesRoot, slug), CHECKLIST_FILENAME);
  const revisioned = await readRevisioned(filePath);
  if (!revisioned) return { items: [], revision: null };
  return {
    items: parseChecklist(revisioned.content),
    revision: revisioned.revision,
  };
}

export async function writeChecklist(
  profilesRoot: string,
  slug: string,
  items: readonly ChecklistItem[],
  expectedRevision: string | null,
): Promise<{ revision: string }> {
  const filePath = join(profileDir(profilesRoot, slug), CHECKLIST_FILENAME);
  return withProfileLock(profilesRoot, () =>
    writeAtomicRevisioned(filePath, serializeChecklist(items), expectedRevision),
  );
}

export async function readHistory(
  profilesRoot: string,
  slug: string,
): Promise<ProfileHistoryDocument> {
  const filePath = join(profileDir(profilesRoot, slug), HISTORY_FILENAME);
  const revisioned = await readRevisioned(filePath);
  if (!revisioned) return { content: "", revision: null };
  return { content: revisioned.content, revision: revisioned.revision };
}

/**
 * Full-document revisioned replace. Phase 9 builds the actual digest-append
 * and prefix-bounding trim logic on top of this primitive (`docs/execution-plan.md`
 * Phase 9) — this phase only needs `history.md` to exist, be readable, and be
 * writable exactly like every other profile document.
 */
export async function writeHistory(
  profilesRoot: string,
  slug: string,
  content: string,
  expectedRevision: string | null,
): Promise<{ revision: string }> {
  const filePath = join(profileDir(profilesRoot, slug), HISTORY_FILENAME);
  return withProfileLock(profilesRoot, () =>
    writeAtomicRevisioned(filePath, content, expectedRevision),
  );
}

async function listNoteFilenames(profilesRoot: string, slug: string): Promise<string[]> {
  const dir = join(profileDir(profilesRoot, slug), CONTEXT_DIRNAME);
  try {
    return (await readdir(dir)).filter(isValidNoteFilename).sort();
  } catch (error) {
    if (isEnoent(error)) return [];
    throw error;
  }
}

export async function listNotes(profilesRoot: string, slug: string): Promise<ProfileNote[]> {
  const dir = join(profileDir(profilesRoot, slug), CONTEXT_DIRNAME);
  const filenames = await listNoteFilenames(profilesRoot, slug);

  const notes: ProfileNote[] = [];
  for (const filename of filenames) {
    const revisioned = await readRevisioned(join(dir, filename));
    if (revisioned)
      notes.push({
        filename,
        content: revisioned.content,
        revision: revisioned.revision,
      });
  }
  return notes;
}

export async function readNote(
  profilesRoot: string,
  slug: string,
  filename: string,
): Promise<ProfileNote | null> {
  assertValidNoteFilename(filename);
  const filePath = join(profileDir(profilesRoot, slug), CONTEXT_DIRNAME, filename);
  const revisioned = await readRevisioned(filePath);
  if (!revisioned) return null;
  return {
    filename,
    content: revisioned.content,
    revision: revisioned.revision,
  };
}

export async function writeNote(
  profilesRoot: string,
  slug: string,
  filename: string,
  content: string,
  expectedRevision: string | null,
): Promise<{ revision: string }> {
  assertValidNoteFilename(filename);
  const filePath = join(profileDir(profilesRoot, slug), CONTEXT_DIRNAME, filename);
  return withProfileLock(profilesRoot, () =>
    writeAtomicRevisioned(filePath, content, expectedRevision),
  );
}

export async function deleteNote(
  profilesRoot: string,
  slug: string,
  filename: string,
  options: { confirmed: boolean },
): Promise<void> {
  if (!options.confirmed) {
    throw new Error("profile.ts: deleteNote requires explicit confirmation (confirmed: true)");
  }
  assertValidNoteFilename(filename);
  const filePath = join(profileDir(profilesRoot, slug), CONTEXT_DIRNAME, filename);
  await withProfileLock(profilesRoot, () => rm(filePath, { force: false }));
}

export async function profileExists(profilesRoot: string, slug: string): Promise<boolean> {
  if (!isValidProfileSlug(slug)) return false;
  return (await readRevisioned(profileDocumentPath(profilesRoot, slug))) !== null;
}

export async function listProfiles(profilesRoot: string): Promise<ProfileSummary[]> {
  let entries: Dirent[];
  try {
    entries = await readdir(profilesRoot, { withFileTypes: true });
  } catch (error) {
    if (isEnoent(error)) return [];
    throw error;
  }

  const summaries: ProfileSummary[] = [];
  for (const entry of entries) {
    // Directory-only, and only names shaped like a real slug — skips stray
    // temp directories (e.g. an interrupted createProfile's `.tmp-create-*`,
    // which starts with `.` and can never match SLUG_PATTERN) without a
    // separate special case.
    if (!entry.isDirectory() || !isValidProfileSlug(entry.name)) continue;
    const doc = await readProfileDocument(profilesRoot, entry.name);
    if (!doc) continue; // a directory with no profile.md is not a real profile
    summaries.push({
      slug: doc.slug,
      name: doc.name,
      confidential: doc.confidential,
      model: doc.model,
      icon: doc.icon,
      noteCount: (await listNoteFilenames(profilesRoot, entry.name)).length,
      audioSaving: doc.audioSaving ?? "default",
    });
  }

  summaries.sort((a, b) => a.name.localeCompare(b.name));
  return summaries;
}

export interface CreateProfileInput {
  name: string;
  confidential?: boolean;
  model?: string;
  icon?: string;
  /** Defaults to {@link BASE_INSTRUCTIONS} — a new profile is never blank. */
  instructions?: string;
}

/**
 * Creates a new profile folder. Rejects an empty or already-taken slug
 * outright (D30: "Profile and note creation reject empty/colliding slugs")
 * rather than silently disambiguating one.
 *
 * The whole folder (`profile.md`, `checklist.md`, `history.md`, an empty
 * `context/`) is built in a temporary sibling directory first, then made
 * live with a single `rename()` (D30, verbatim: "construct a complete
 * temporary folder before its single rename into place") — a crash partway
 * through creation never leaves a half-built profile visible under its real
 * slug; on any failure the temp directory is removed and nothing under the
 * real slug is ever created.
 */
export async function createProfile(
  profilesRoot: string,
  input: CreateProfileInput,
): Promise<RevisionedProfileDocument> {
  const trimmedName = input.name.trim();
  if (trimmedName.length === 0) {
    throw new Error("profile.ts: createProfile requires a non-empty name");
  }

  const slug = deriveProfileSlug(trimmedName);
  if (slug.length === 0) {
    throw new Error(`profile.ts: name ${JSON.stringify(input.name)} does not derive a usable slug`);
  }
  await withProfileLock(profilesRoot, async () => {
    if (await profileExists(profilesRoot, slug)) {
      throw new Error(`profile.ts: a profile with slug ${JSON.stringify(slug)} already exists`);
    }

    await mkdir(profilesRoot, { recursive: true });
    const tmpDir = join(profilesRoot, `.tmp-create-${randomBytes(6).toString("hex")}`);
    const finalDir = join(profilesRoot, slug);

    try {
      await mkdir(join(tmpDir, CONTEXT_DIRNAME), { recursive: true });

      const serializedProfile = serializeFrontmatter({
        managed: {
          name: trimmedName,
          confidential: input.confidential ?? false,
          ...(input.model && input.model.trim().length > 0 ? { model: input.model } : {}),
          ...(input.icon && input.icon.trim().length > 0 ? { icon: input.icon.trim() } : {}),
        },
        unknownLines: [],
        body: input.instructions ?? BASE_INSTRUCTIONS,
      });

      await writeFile(join(tmpDir, PROFILE_DOCUMENT_FILENAME), serializedProfile, "utf8");
      await writeFile(join(tmpDir, CHECKLIST_FILENAME), "", "utf8");
      await writeFile(join(tmpDir, HISTORY_FILENAME), "", "utf8");

      await rename(tmpDir, finalDir);
    } catch (error) {
      await rm(tmpDir, { recursive: true, force: true });
      throw error;
    }
  });

  const created = await readProfileDocument(profilesRoot, slug);
  if (!created) {
    throw new Error(
      `profile.ts: profile ${JSON.stringify(slug)} could not be read back right after creation`,
    );
  }
  return created;
}

/** Guarded: refuses to delete anything unless `confirmed: true` is passed explicitly — a UI-level confirmation dialog belongs in apps/desktop, this is the guard that a bare call cannot bypass. */
export async function deleteProfile(
  profilesRoot: string,
  slug: string,
  options: { confirmed: boolean },
): Promise<void> {
  if (!options.confirmed) {
    throw new Error("profile.ts: deleteProfile requires explicit confirmation (confirmed: true)");
  }
  await withProfileLock(profilesRoot, async () => {
    if (!(await profileExists(profilesRoot, slug))) {
      throw new Error(`profile.ts: no profile found at slug ${JSON.stringify(slug)}`);
    }
    await rm(profileDir(profilesRoot, slug), { recursive: true, force: false });
  });
}

// Re-exported so callers that only import from "profile" (e.g. the IPC
// boundary in apps/desktop) can compute a fingerprint for a document they
// already have in memory (e.g. right after a create) without a second import.
export { computeRevision } from "./atomic-file";
