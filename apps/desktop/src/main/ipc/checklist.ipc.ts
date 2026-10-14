import { ipcMain } from "electron";
import {
  IPC_CHANNELS,
  isChecklistItemId,
  isChecklistSessionId,
  type SessionChecklistSnapshot,
} from "@shared/types";
import type { SessionChecklistStore } from "../checklist/session-checklist-store";

export interface RegisterChecklistIpcOptions {
  store: SessionChecklistStore;
  /** main -> every window. Injected so this module stays free of `BrowserWindow`. */
  broadcast: (channel: string, payload: unknown) => void;
}

/**
 * The session checklist's channels. Main owns the list (it lives in the
 * session's own folder); a renderer asks for it, ticks an item or adds a
 * reminder, and every change is broadcast with the whole list so the panel and
 * the widget never disagree about the count.
 *
 * Every payload is validated here: a session id becomes a folder name and an
 * item id is matched against the file, so neither is trusted from a renderer.
 */
export function registerChecklistIpc(options: RegisterChecklistIpcOptions): void {
  const { store, broadcast } = options;

  const publish = (sessionId: string, items: SessionChecklistSnapshot["items"] | null) => {
    if (!items) return null;
    const snapshot: SessionChecklistSnapshot = { sessionId, items };
    broadcast(IPC_CHANNELS.checklistChanged, snapshot);
    return snapshot;
  };

  ipcMain.handle(
    IPC_CHANNELS.checklistGet,
    async (_event, sessionId: unknown): Promise<SessionChecklistSnapshot | null> => {
      if (!isChecklistSessionId(sessionId)) {
        throw new Error("checklist:get expects a session id");
      }
      const items = await store.get(sessionId);
      return items ? { sessionId, items } : null;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.checklistToggle,
    async (_event, sessionId: unknown, itemId: unknown) => {
      if (!isChecklistSessionId(sessionId) || !isChecklistItemId(itemId)) {
        throw new Error("checklist:toggle expects a session id and an item id");
      }
      return publish(sessionId, await store.toggle(sessionId, itemId));
    },
  );

  ipcMain.handle(IPC_CHANNELS.checklistAdd, async (_event, sessionId: unknown, text: unknown) => {
    if (!isChecklistSessionId(sessionId) || typeof text !== "string") {
      throw new Error("checklist:add expects a session id and a text");
    }
    return publish(sessionId, await store.add(sessionId, text));
  });
}
