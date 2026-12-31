import { RevisionMismatchError } from "@invisible-assistant/overlay-core/atomic-file";
import { parseChecklist, serializeChecklist } from "@invisible-assistant/overlay-core/checklist";
import {
  createProfile,
  deleteNote as pureDeleteNote,
  deleteProfile as pureDeleteProfile,
  isValidNoteFilename,
  isValidProfileSlug,
  listNotes,
  listProfiles,
  readChecklist,
  readNote,
  readProfileDocument,
  writeChecklist,
  writeNote as pureWriteNote,
  writeProfileDocument,
  type ProfileNote,
  type ProfileSummary,
  type RevisionedProfileDocument,
} from "@invisible-assistant/overlay-core/profile";
import { ipcMain } from "electron";
import {
  IPC_CHANNELS,
  isProfileAudioSaving,
  type ProfileAudioSaving,
  type ProfileChecklistDto,
  type ProfileDocumentDto,
  type ProfileEditorSnapshotDto,
  type ProfileNoteDto,
  type ProfileOperationResult,
  type ProfileSummaryDto,
} from "@shared/types";

/**
 * The profile editor's IPC boundary (`docs/execution-plan.md` Phase 6).
 *
 * Every handler validates its input — a profile *slug*, a note *filename*,
 * plain strings/booleans — before it ever reaches
 * `@invisible-assistant/overlay-core/profile`. Nothing here accepts a raw
 * filesystem path from the renderer at all (D30: "The IPC boundary accepts
 * ids, never file paths, and validates containment below `profiles/`") —
 * `isValidProfileSlug`/`isValidNoteFilename` are the same regexes the pure
 * package itself enforces before touching disk, so a malformed or
 * traversal-shaped id is rejected twice, independently, before any
 * filesystem call.
 *
 * `isSessionActive` is this phase's named seam for D30's "the editor is
 * read-only while a session runs": there is no session concept yet
 * (Phases 7-9), so `bootstrap()` wires this to a function that always
 * returns `false`. Whichever phase starts a real live session should pass a
 * real `isSessionActive` here instead of touching this file's logic at all —
 * every mutating handler already checks it first and returns the `"locked"`
 * error shape unchanged.
 */
export interface ProfilesIpcDeps {
  profilesRoot: string;
  isSessionActive: () => boolean;
  /** Called after a profile is deleted, so sync can keep a seed deletion tombstone. */
  onProfileDeleted?: (slug: string) => void;
}

export function registerProfilesIpc(deps: ProfilesIpcDeps): void {
  const { profilesRoot, isSessionActive, onProfileDeleted } = deps;

  ipcMain.handle(IPC_CHANNELS.profilesList, async (): Promise<ProfileSummaryDto[]> => {
    const summaries = await listProfiles(profilesRoot);
    return summaries.map(toProfileSummaryDto);
  });

  ipcMain.handle(
    IPC_CHANNELS.profilesGet,
    async (_event, rawSlug: unknown): Promise<ProfileEditorSnapshotDto | null> => {
      const slug = validateSlug(rawSlug);
      const [document, notes, checklist] = await Promise.all([
        readProfileDocument(profilesRoot, slug),
        listNotes(profilesRoot, slug),
        readChecklist(profilesRoot, slug),
      ]);
      if (!document) return null;
      return {
        document: toProfileDocumentDto(document),
        notes: notes.map(toProfileNoteDto),
        checklist: toChecklistDto(checklist.items, checklist.revision),
      };
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.profilesCreate,
    async (_event, rawInput: unknown): Promise<ProfileOperationResult<ProfileDocumentDto>> => {
      const locked = lockedResult(isSessionActive);
      if (locked) return locked;

      const input = expectRecord(rawInput, "profiles:create");
      const name = expectString(input.name, "name");
      const confidential = expectOptionalBoolean(input.confidential, "confidential");
      const model = expectOptionalString(input.model, "model");
      const icon = expectOptionalString(input.icon, "icon");
      const instructions = expectOptionalString(input.instructions, "instructions");

      try {
        const created = await createProfile(profilesRoot, {
          name,
          confidential,
          model,
          icon,
          instructions,
        });
        return { ok: true, value: toProfileDocumentDto(created) };
      } catch (error) {
        const message = errorMessage(error);
        const kind = message.includes("already exists") ? "collision" : "invalid";
        return { ok: false, error: { kind, message } };
      }
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.profilesUpdateDocument,
    async (_event, rawInput: unknown): Promise<ProfileOperationResult<ProfileDocumentDto>> => {
      const locked = lockedResult(isSessionActive);
      if (locked) return locked;

      const input = expectRecord(rawInput, "profiles:update-document");
      const slug = validateSlug(input.slug);
      const name = expectString(input.name, "name");
      const confidential = expectBoolean(input.confidential, "confidential");
      const model = expectOptionalString(input.model, "model");
      const icon = expectOptionalString(input.icon, "icon");
      const audioSaving = expectOptionalAudioSaving(input.audioSaving);
      const instructions = expectString(input.instructions, "instructions");
      const unknownFrontmatterLines = expectStringArray(
        input.unknownFrontmatterLines,
        "unknownFrontmatterLines",
      );
      const expectedRevision = expectStringOrNull(input.expectedRevision, "expectedRevision");

      try {
        await writeProfileDocument(
          profilesRoot,
          slug,
          { name, confidential, model, icon, audioSaving, instructions, unknownFrontmatterLines },
          expectedRevision,
        );
        const fresh = await readProfileDocument(profilesRoot, slug);
        if (!fresh) {
          return {
            ok: false,
            error: { kind: "not-found", message: `Profile "${slug}" no longer exists.` },
          };
        }
        return { ok: true, value: toProfileDocumentDto(fresh) };
      } catch (error) {
        if (error instanceof RevisionMismatchError) {
          const current = await readProfileDocument(profilesRoot, slug);
          return {
            ok: false,
            error: { kind: "revision-conflict", message: "This profile changed outside the app." },
            current: current ? toProfileDocumentDto(current) : undefined,
          };
        }
        return { ok: false, error: { kind: "invalid", message: errorMessage(error) } };
      }
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.profilesUpdateChecklist,
    async (_event, rawInput: unknown): Promise<ProfileOperationResult<ProfileChecklistDto>> => {
      const locked = lockedResult(isSessionActive);
      if (locked) return locked;

      const input = expectRecord(rawInput, "profiles:update-checklist");
      const slug = validateSlug(input.slug);
      const text = expectString(input.text, "text");
      const expectedRevision = expectStringOrNull(input.expectedRevision, "expectedRevision");

      try {
        const items = parseChecklist(text);
        const { revision } = await writeChecklist(profilesRoot, slug, items, expectedRevision);
        return { ok: true, value: toChecklistDto(items, revision) };
      } catch (error) {
        if (error instanceof RevisionMismatchError) {
          const current = await readChecklist(profilesRoot, slug);
          return {
            ok: false,
            error: { kind: "revision-conflict", message: "The checklist changed outside the app." },
            current: toChecklistDto(current.items, current.revision),
          };
        }
        return { ok: false, error: { kind: "invalid", message: errorMessage(error) } };
      }
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.profilesUpdateNote,
    async (_event, rawInput: unknown): Promise<ProfileOperationResult<ProfileNoteDto>> => {
      const locked = lockedResult(isSessionActive);
      if (locked) return locked;

      const input = expectRecord(rawInput, "profiles:update-note");
      const slug = validateSlug(input.slug);
      const filename = validateNoteFilename(input.filename);
      const content = expectString(input.content, "content");
      const expectedRevision = expectStringOrNull(input.expectedRevision, "expectedRevision");

      try {
        const { revision } = await pureWriteNote(
          profilesRoot,
          slug,
          filename,
          content,
          expectedRevision,
        );
        return { ok: true, value: { filename, content, revision } };
      } catch (error) {
        if (error instanceof RevisionMismatchError) {
          const current = await readNoteOrNull(profilesRoot, slug, filename);
          return {
            ok: false,
            error: { kind: "revision-conflict", message: "This note changed outside the app." },
            current: current ?? undefined,
          };
        }
        return { ok: false, error: { kind: "invalid", message: errorMessage(error) } };
      }
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.profilesDeleteNote,
    async (_event, rawInput: unknown): Promise<ProfileOperationResult<undefined>> => {
      const locked = lockedResult(isSessionActive);
      if (locked) return locked;

      const input = expectRecord(rawInput, "profiles:delete-note");
      const slug = validateSlug(input.slug);
      const filename = validateNoteFilename(input.filename);
      const confirmed = expectBoolean(input.confirmed, "confirmed");
      if (!confirmed) {
        return {
          ok: false,
          error: { kind: "invalid", message: "Deleting a note requires confirmation." },
        };
      }

      try {
        await pureDeleteNote(profilesRoot, slug, filename, { confirmed: true });
        return { ok: true, value: undefined };
      } catch (error) {
        return { ok: false, error: { kind: "not-found", message: errorMessage(error) } };
      }
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.profilesDelete,
    async (_event, rawInput: unknown): Promise<ProfileOperationResult<undefined>> => {
      const locked = lockedResult(isSessionActive);
      if (locked) return locked;

      const input = expectRecord(rawInput, "profiles:delete");
      const slug = validateSlug(input.slug);
      const confirmed = expectBoolean(input.confirmed, "confirmed");
      if (!confirmed) {
        return {
          ok: false,
          error: { kind: "invalid", message: "Deleting a profile requires confirmation." },
        };
      }

      try {
        await pureDeleteProfile(profilesRoot, slug, { confirmed: true });
        onProfileDeleted?.(slug);
        return { ok: true, value: undefined };
      } catch (error) {
        return { ok: false, error: { kind: "not-found", message: errorMessage(error) } };
      }
    },
  );

  ipcMain.handle(IPC_CHANNELS.profilesIsLocked, () => isSessionActive());
}

// ---- DTO mapping -----------------------------------------------------

function toProfileSummaryDto(summary: ProfileSummary): ProfileSummaryDto {
  return {
    slug: summary.slug,
    name: summary.name,
    confidential: summary.confidential,
    model: summary.model,
    icon: summary.icon,
    noteCount: summary.noteCount,
    audioSaving: summary.audioSaving,
  };
}

function toProfileDocumentDto(document: RevisionedProfileDocument): ProfileDocumentDto {
  return {
    slug: document.slug,
    name: document.name,
    confidential: document.confidential,
    model: document.model,
    icon: document.icon,
    audioSaving: document.audioSaving,
    instructions: document.instructions,
    unknownFrontmatterLines: document.unknownFrontmatterLines,
    revision: document.revision,
  };
}

function toProfileNoteDto(note: ProfileNote): ProfileNoteDto {
  return { filename: note.filename, content: note.content, revision: note.revision };
}

function toChecklistDto(
  items: { id: string; text: string }[],
  revision: string | null,
): ProfileChecklistDto {
  return { text: serializeChecklist(items), revision };
}

async function readNoteOrNull(
  profilesRoot: string,
  slug: string,
  filename: string,
): Promise<ProfileNoteDto | null> {
  const note = await readNote(profilesRoot, slug, filename);
  return note ? toProfileNoteDto(note) : null;
}

// ---- input validation --------------------------------------------------
// Trust nothing from the renderer: every field is checked before it reaches
// the pure package or the filesystem, matching this codebase's established
// convention (see `shortcuts.ipc.ts`'s `validateShortcutPatch`).

function lockedResult(
  isSessionActive: () => boolean,
): { ok: false; error: { kind: "locked"; message: string } } | null {
  if (!isSessionActive()) return null;
  return {
    ok: false,
    error: { kind: "locked", message: "The profile editor is locked while a session is running." },
  };
}

function expectRecord(value: unknown, context: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null) {
    throw new Error(`${context} expects an object`);
  }
  return value as Record<string, unknown>;
}

function expectString(value: unknown, field: string): string {
  if (typeof value !== "string") throw new Error(`profiles: expected "${field}" to be a string`);
  return value;
}

function expectOptionalString(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined;
  return expectString(value, field);
}

function expectBoolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") throw new Error(`profiles: expected "${field}" to be a boolean`);
  return value;
}

function expectOptionalBoolean(value: unknown, field: string): boolean | undefined {
  if (value === undefined) return undefined;
  return expectBoolean(value, field);
}

function expectOptionalAudioSaving(value: unknown): ProfileAudioSaving | undefined {
  if (value === undefined) return undefined;
  if (!isProfileAudioSaving(value)) {
    throw new Error('profiles: expected "audioSaving" to be "default", "always" or "never"');
  }
  return value;
}

function expectStringOrNull(value: unknown, field: string): string | null {
  if (value === null) return null;
  return expectString(value, field);
}

function expectStringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === "string")) {
    throw new Error(`profiles: expected "${field}" to be an array of strings`);
  }
  return value;
}

function validateSlug(value: unknown): string {
  if (typeof value !== "string" || !isValidProfileSlug(value)) {
    throw new Error("profiles: expected a valid profile slug");
  }
  return value;
}

function validateNoteFilename(value: unknown): string {
  if (typeof value !== "string" || !isValidNoteFilename(value)) {
    throw new Error("profiles: expected a valid note filename");
  }
  return value;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
