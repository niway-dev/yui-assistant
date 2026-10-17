import { ipcMain } from "electron";
import {
  IPC_CHANNELS,
  isChecklistSessionId,
  isCreateMeetingThreadInput,
  isMeetingThreadId,
  isThreadEdit,
  type MeetingThreadResult,
} from "@shared/types";
import type { MeetingThreadStore } from "../meeting-threads/meeting-thread-store";

export interface RegisterMeetingThreadsIpcOptions {
  store: MeetingThreadStore;
  /** main -> every window. Injected so this module stays free of `BrowserWindow`. */
  broadcast: (channel: string, payload?: unknown) => void;
}

function invalid(message: string): MeetingThreadResult<never> {
  return { ok: false, error: { kind: "invalid", message } };
}

/** Profile slugs are folder names under `profiles/`; the same shape check. */
function isProfileSlug(value: unknown): value is string {
  return isChecklistSessionId(value);
}

/**
 * The meeting-thread channels (ADR-0050). Every payload is validated here —
 * thread ids become folder names and session ids name `session.json` files,
 * so neither is trusted from a renderer. A refused change answers a
 * `MeetingThreadResult` error rather than throwing; a successful one is
 * followed by `meeting-threads:changed` so every window re-reads.
 */
export function registerMeetingThreadsIpc(options: RegisterMeetingThreadsIpcOptions): void {
  const { store, broadcast } = options;

  const announce = <T>(result: MeetingThreadResult<T>): MeetingThreadResult<T> => {
    if (result.ok) broadcast(IPC_CHANNELS.meetingThreadsChanged);
    return result;
  };

  ipcMain.handle(IPC_CHANNELS.meetingThreadsList, () => store.list());

  ipcMain.handle(IPC_CHANNELS.meetingThreadsCreate, async (_event, input: unknown) => {
    if (!isCreateMeetingThreadInput(input)) return invalid("A thread needs a name.");
    if (input.defaultProfileSlug !== null && !isProfileSlug(input.defaultProfileSlug)) {
      return invalid("Unknown default profile.");
    }
    return announce(await store.create(input));
  });

  ipcMain.handle(
    IPC_CHANNELS.meetingThreadsEdit,
    async (_event, threadId: unknown, edit: unknown) => {
      if (!isMeetingThreadId(threadId) || !isThreadEdit(edit)) {
        return invalid("meeting-threads:edit expects a thread id and a known edit.");
      }
      if (
        edit.type === "set-default-profile" &&
        edit.profileSlug !== null &&
        !isProfileSlug(edit.profileSlug)
      ) {
        return invalid("Unknown default profile.");
      }
      if (
        edit.type === "add-item" &&
        edit.sourceSessionId !== null &&
        !isChecklistSessionId(edit.sourceSessionId)
      ) {
        return invalid("Unknown source call.");
      }
      return announce(await store.edit(threadId, edit));
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.meetingThreadsAssignSession,
    async (_event, sessionId: unknown, threadId: unknown) => {
      if (!isChecklistSessionId(sessionId) || (threadId !== null && !isMeetingThreadId(threadId))) {
        return invalid(
          "meeting-threads:assign-session expects a session id and a thread id or null.",
        );
      }
      return announce(await store.assignSession(sessionId, threadId));
    },
  );

  ipcMain.handle(IPC_CHANNELS.meetingThreadsGetProfileDefaults, () => store.getProfileDefaults());

  ipcMain.handle(
    IPC_CHANNELS.meetingThreadsSetProfileDefault,
    async (_event, profileSlug: unknown, threadId: unknown) => {
      if (!isProfileSlug(profileSlug) || (threadId !== null && !isMeetingThreadId(threadId))) {
        return invalid("Expected a profile and a thread id or null.");
      }
      return announce(await store.setProfileDefault(profileSlug, threadId));
    },
  );
}
