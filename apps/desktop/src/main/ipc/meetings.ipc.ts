import {
  createMeeting,
  deleteMeeting,
  isValidMeetingSlug,
  listMeetings,
  MEETING_NAME_MAX_LENGTH,
  renameMeeting,
  type Meeting,
} from "@invisible-assistant/overlay-core/meetings";
import {
  assignSessionsToMeeting,
  deleteSession,
  isValidSessionId,
} from "@invisible-assistant/overlay-core/session-store";
import { BrowserWindow, ipcMain } from "electron";
import { IPC_CHANNELS, type MeetingDto } from "@shared/types";

export interface RegisterMeetingsIpcOptions {
  meetingsRoot: string;
  sessionsRoot: string;
  /** The live session, which `session:delete` must never remove. */
  getActiveSessionId: () => string | null;
}

/**
 * Threads (meetings) and the History actions that act on stored calls.
 *
 * The renderer only ever sends slugs and session ids, never paths. Each is
 * validated here (`isValidMeetingSlug` / `isValidSessionId` accept one plain
 * path segment) before it can reach disk, and the pure package re-checks it.
 * Deleting a thread unassigns its calls and never deletes one (ADR-0050).
 * The confirmation dialog for `session:delete` is the renderer's job; this
 * handler's own guard is the active session.
 */
export function registerMeetingsIpc(options: RegisterMeetingsIpcOptions): void {
  const { meetingsRoot, sessionsRoot, getActiveSessionId } = options;

  const broadcast = (channel: string): void => {
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send(channel);
  };

  ipcMain.handle(
    IPC_CHANNELS.meetingsList,
    async (): Promise<MeetingDto[]> => (await listMeetings(meetingsRoot)).map(toDto),
  );

  ipcMain.handle(IPC_CHANNELS.meetingsCreate, async (_event, rawName: unknown) => {
    const name = validateName(rawName, "meetings:create");
    const meeting = await createMeeting(meetingsRoot, { name });
    broadcast(IPC_CHANNELS.meetingsChanged);
    return toDto(meeting);
  });

  ipcMain.handle(
    IPC_CHANNELS.meetingsRename,
    async (_event, rawSlug: unknown, rawName: unknown) => {
      const slug = validateSlug(rawSlug, "meetings:rename");
      const name = validateName(rawName, "meetings:rename");
      const meeting = await renameMeeting(meetingsRoot, slug, name);
      broadcast(IPC_CHANNELS.meetingsChanged);
      return toDto(meeting);
    },
  );

  ipcMain.handle(IPC_CHANNELS.meetingsDelete, async (_event, rawSlug: unknown): Promise<void> => {
    const slug = validateSlug(rawSlug, "meetings:delete");
    await deleteMeeting(meetingsRoot, sessionsRoot, slug, {
      confirmed: true,
    });
    broadcast(IPC_CHANNELS.meetingsChanged);
    // Its calls were unassigned, so History's list changed too.
    broadcast(IPC_CHANNELS.sessionHistoryChanged);
  });

  ipcMain.handle(
    IPC_CHANNELS.sessionAssignMeeting,
    async (_event, rawSessionIds: unknown, rawSlug: unknown): Promise<void> => {
      const sessionIds = validateSessionIds(rawSessionIds, "session:assign-meeting");
      const slug = rawSlug === null ? null : validateSlug(rawSlug, "session:assign-meeting");
      await assignSessionsToMeeting(sessionsRoot, meetingsRoot, sessionIds, slug);
      broadcast(IPC_CHANNELS.sessionHistoryChanged);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.sessionDelete,
    async (_event, rawSessionIds: unknown): Promise<void> => {
      const sessionIds = validateSessionIds(rawSessionIds, "session:delete");
      const active = getActiveSessionId();
      if (active !== null && sessionIds.includes(active)) {
        throw new Error("session:delete refused: the active session cannot be deleted");
      }
      for (const sessionId of sessionIds) {
        await deleteSession(sessionsRoot, sessionId, { confirmed: true });
      }
      broadcast(IPC_CHANNELS.sessionHistoryChanged);
    },
  );
}

function toDto(meeting: Meeting): MeetingDto {
  return {
    slug: meeting.slug,
    name: meeting.name,
    createdAt: meeting.createdAt,
  };
}

function validateSlug(raw: unknown, channel: string): string {
  if (typeof raw !== "string" || !isValidMeetingSlug(raw)) {
    throw new Error(`${channel} expects a valid thread slug`);
  }
  return raw;
}

function validateName(raw: unknown, channel: string): string {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    throw new Error(`${channel} expects a non-empty name`);
  }
  if (raw.trim().length > MEETING_NAME_MAX_LENGTH) {
    throw new Error(`${channel} expects a name of at most ${MEETING_NAME_MAX_LENGTH} characters`);
  }
  return raw;
}

/** Non-empty array of valid ids; every id is checked before the caller touches disk. */
function validateSessionIds(raw: unknown, channel: string): string[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error(`${channel} expects a non-empty array of session ids`);
  }
  const ids: string[] = [];
  for (const id of raw) {
    if (!isValidSessionId(id)) throw new Error(`${channel} expects valid session ids`);
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}
