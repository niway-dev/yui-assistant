import { ipcMain } from "electron";
import { IPC_CHANNELS } from "@shared/types";
import {
  collectSpeakerSuggestions,
  patchSessionSpeakers,
  readSessionSpeakers,
  validatePatch,
  validateSessionId,
  validateSuggestionsRequest,
} from "../session/session-speakers-store";

export interface RegisterSessionSpeakersIpcOptions {
  sessionsRoot: string;
  broadcast: (channel: string, payload: unknown) => void;
}

/**
 * The renderer's door to `sessions/<id>/speakers.json` (ADR-0096): read,
 * patch (then broadcast the change) and name suggestions. The storage itself
 * lives in `session/session-speakers-store.ts`.
 */
export function registerSessionSpeakersIpc(options: RegisterSessionSpeakersIpcOptions): void {
  const { sessionsRoot, broadcast } = options;

  ipcMain.handle(IPC_CHANNELS.sessionSpeakersGet, async (_event, rawId: unknown) => {
    const sessionId = validateSessionId(rawId, IPC_CHANNELS.sessionSpeakersGet);
    return readSessionSpeakers(sessionsRoot, sessionId);
  });

  ipcMain.handle(IPC_CHANNELS.sessionSpeakersPatch, async (_event, raw: unknown) => {
    const patch = validatePatch(raw);
    const next = await patchSessionSpeakers(sessionsRoot, patch);
    broadcast(IPC_CHANNELS.sessionSpeakersChanged, patch.sessionId);
    return next;
  });

  ipcMain.handle(IPC_CHANNELS.sessionSpeakerSuggestions, async (_event, raw: unknown) => {
    const request = validateSuggestionsRequest(raw);
    return collectSpeakerSuggestions(sessionsRoot, request);
  });
}
