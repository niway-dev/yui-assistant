import { RevisionMismatchError } from "@invisible-assistant/overlay-core/atomic-file";
import {
  createScript,
  deleteScript,
  isValidScriptFilename,
  listScripts,
  markScriptUsed,
  readScript,
  ScriptNotFoundError,
  updateScript,
  type Script,
} from "@invisible-assistant/overlay-core/scripts";
import { ipcMain } from "electron";
import { IPC_CHANNELS, type ScriptDto, type ScriptOperationResult } from "@shared/types";

export interface RegisterScriptsIpcOptions {
  /** `<userData>/scripts`, a sibling of `profiles/`. */
  scriptsRoot: string;
  /** main -> every window. Injected so this module stays free of `BrowserWindow`. */
  broadcast: (channel: string, payload?: unknown) => void;
}

/**
 * App-wide scripts (ADR-0090). The renderer sends filenames and text, never a
 * path: every filename is checked here (one `.md` path segment, no leading
 * dot) before it reaches disk, and the pure store checks it again.
 *
 * Nothing in the Ask, recap, digest or payload path imports this module or
 * the store behind it; `scripts-boundary.test.ts` keeps it so. Scripts are not
 * under the profile editor's session lock: saving one mid-session is the
 * point. Every change is broadcast so the panel and the main window agree.
 */
export function registerScriptsIpc(options: RegisterScriptsIpcOptions): void {
  const { scriptsRoot, broadcast } = options;
  const changed = (): void => broadcast(IPC_CHANNELS.scriptsChanged);

  ipcMain.handle(
    IPC_CHANNELS.scriptsList,
    async (): Promise<ScriptDto[]> => (await listScripts(scriptsRoot)).map(toDto),
  );

  ipcMain.handle(
    IPC_CHANNELS.scriptsGet,
    async (_event, rawFilename: unknown): Promise<ScriptDto | null> => {
      const filename = validateFilename(rawFilename, "scripts:get");
      const script = await readScript(scriptsRoot, filename);
      return script ? toDto(script) : null;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.scriptsSave,
    async (_event, rawInput: unknown): Promise<ScriptOperationResult<ScriptDto>> => {
      const input = expectRecord(rawInput, "scripts:save");
      const filename =
        input.filename === null ? null : validateFilename(input.filename, "scripts:save");
      const title = expectString(input.title, "scripts:save", "title");
      const content = expectString(input.content, "scripts:save", "content");
      const expectedRevision = input.expectedRevision;
      if (expectedRevision !== null && typeof expectedRevision !== "string") {
        throw new Error("scripts:save expects expectedRevision to be a string or null");
      }

      try {
        const script =
          filename === null
            ? await createScript(scriptsRoot, { title, content })
            : await updateScript(scriptsRoot, { filename, title, content, expectedRevision });
        changed();
        return { ok: true, value: toDto(script) };
      } catch (error) {
        if (error instanceof RevisionMismatchError && filename !== null) {
          const current = await readScript(scriptsRoot, filename);
          return {
            ok: false,
            error: { kind: "revision-conflict", message: "This script changed outside the app." },
            ...(current ? { current: toDto(current) } : {}),
          };
        }
        if (error instanceof ScriptNotFoundError) {
          return { ok: false, error: { kind: "not-found", message: error.message } };
        }
        return { ok: false, error: { kind: "invalid", message: messageOf(error) } };
      }
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.scriptsDelete,
    async (_event, rawInput: unknown): Promise<ScriptOperationResult<undefined>> => {
      const input = expectRecord(rawInput, "scripts:delete");
      const filename = validateFilename(input.filename, "scripts:delete");
      if (input.confirmed !== true) {
        return {
          ok: false,
          error: { kind: "invalid", message: "Deleting a script requires confirmation." },
        };
      }
      try {
        await deleteScript(scriptsRoot, filename, { confirmed: true });
      } catch (error) {
        if (error instanceof ScriptNotFoundError) {
          return { ok: false, error: { kind: "not-found", message: error.message } };
        }
        throw error;
      }
      changed();
      return { ok: true, value: undefined };
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.scriptsMarkUsed,
    async (_event, rawFilename: unknown): Promise<void> => {
      const filename = validateFilename(rawFilename, "scripts:mark-used");
      try {
        await markScriptUsed(scriptsRoot, filename);
      } catch (error) {
        // Deleted in the other window a moment ago: nothing to mark, nothing to announce.
        if (error instanceof ScriptNotFoundError) return;
        throw error;
      }
      changed();
    },
  );
}

function toDto(script: Script): ScriptDto {
  return {
    filename: script.filename,
    title: script.title,
    content: script.content,
    revision: script.revision,
    lastUsedAt: script.lastUsedAt,
  };
}

function validateFilename(raw: unknown, channel: string): string {
  if (!isValidScriptFilename(raw)) throw new Error(`${channel} expects a valid script filename`);
  return raw;
}

function expectRecord(raw: unknown, channel: string): Record<string, unknown> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error(`${channel} expects an object`);
  }
  return raw as Record<string, unknown>;
}

function expectString(raw: unknown, channel: string, field: string): string {
  if (typeof raw !== "string") throw new Error(`${channel} expects ${field} to be a string`);
  return raw;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
