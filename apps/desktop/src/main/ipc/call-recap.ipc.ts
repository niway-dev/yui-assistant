import {
  callRecapStateOf,
  listCallRecapVersions,
  readCallRecapVersion,
} from "@invisible-assistant/overlay-core/call-recap-store";
import {
  isValidSessionId,
  readSessionMetadata,
} from "@invisible-assistant/overlay-core/session-store";
import { ipcMain } from "electron";
import {
  IPC_CHANNELS,
  type CallRecapEnsureResult,
  type CallRecapRegenerateResult,
  type CallRecapView,
} from "@shared/types";
import type { CallRecapRunner } from "../call-recap/call-recap-runner";
import type { FreeSessionsGate } from "../free-sessions/free-sessions-service";

export interface RegisterCallRecapIpcOptions {
  sessionsRoot: string;
  runner: Pick<CallRecapRunner, "regenerate" | "ensurePending" | "viewState">;
  /** Free-sessions policy for the manual Regenerate action (ADR-0095); never charges. Absent in tests. */
  freeSessions?: FreeSessionsGate;
}

const MAX_ENSURE_IDS = 500;

function validateSessionId(raw: unknown, channel: string): string {
  if (!isValidSessionId(raw)) throw new Error(`${channel} expects a valid session id`);
  return raw;
}

/**
 * The call recap's request/response surface (ADR-0082). The renderer sends a
 * session id (and a version number), never a path; main reads
 * `sessions/<id>/recaps/` and `session.json`. Broadcasts (`call-recap:started`
 * / `call-recap:finished`) are wired where the runner is built, in
 * `bootstrap()`, like the digest's.
 */
export function registerCallRecapIpc(options: RegisterCallRecapIpcOptions): void {
  const { sessionsRoot, runner } = options;

  ipcMain.handle(
    IPC_CHANNELS.callRecapGet,
    async (_event, rawId: unknown, rawVersion: unknown): Promise<CallRecapView> => {
      const sessionId = validateSessionId(rawId, IPC_CHANNELS.callRecapGet);
      if (
        rawVersion !== undefined &&
        rawVersion !== null &&
        !(typeof rawVersion === "number" && Number.isInteger(rawVersion) && rawVersion > 0)
      ) {
        throw new Error(`${IPC_CHANNELS.callRecapGet} expects a positive version number or none`);
      }
      const metadata = await readSessionMetadata(sessionsRoot, sessionId);
      if (!metadata)
        throw new Error(`${IPC_CHANNELS.callRecapGet}: no stored session ${sessionId}`);
      const state = runner.viewState(callRecapStateOf(metadata), sessionId);
      const versions = await listCallRecapVersions(sessionsRoot, sessionId);
      const wanted =
        typeof rawVersion === "number" ? rawVersion : state.latestVersion || versions.at(-1) || 0;
      const recap = wanted > 0 ? await readCallRecapVersion(sessionsRoot, sessionId, wanted) : null;
      return { state, recap, versions };
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.callRecapListVersions,
    (_event, rawId: unknown): Promise<number[]> =>
      listCallRecapVersions(
        sessionsRoot,
        validateSessionId(rawId, IPC_CHANNELS.callRecapListVersions),
      ),
  );

  ipcMain.handle(
    IPC_CHANNELS.callRecapRegenerate,
    async (_event, rawId: unknown): Promise<CallRecapRegenerateResult> => {
      const sessionId = validateSessionId(rawId, IPC_CHANNELS.callRecapRegenerate);
      if (options.freeSessions) {
        const metadata = await readSessionMetadata(sessionsRoot, sessionId);
        if (metadata && metadata.endedAt !== null) {
          const check = options.freeSessions.check({ sessionId, startedAt: metadata.startedAt });
          if (!check.ok) return { started: false, refused: check.code };
        }
      }
      return runner.regenerate(sessionId);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.callRecapEnsure,
    async (_event, rawIds: unknown): Promise<CallRecapEnsureResult> => {
      if (rawIds === undefined || rawIds === null) {
        return { queued: await runner.ensurePending() };
      }
      if (
        !Array.isArray(rawIds) ||
        rawIds.length > MAX_ENSURE_IDS ||
        !rawIds.every((id) => isValidSessionId(id))
      ) {
        throw new Error(`${IPC_CHANNELS.callRecapEnsure} expects valid session ids or nothing`);
      }
      return { queued: await runner.ensurePending(rawIds as string[]) };
    },
  );
}
