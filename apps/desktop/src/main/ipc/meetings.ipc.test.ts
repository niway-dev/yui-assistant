import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSession, listSessions } from "@invisible-assistant/overlay-core/session-store";
import { BrowserWindow, ipcMain } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS, type MeetingDto } from "@shared/types";
import { registerMeetingsIpc } from "./meetings.ipc";

vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn() },
  BrowserWindow: { getAllWindows: vi.fn() },
}));

type Handler = (event: unknown, ...args: unknown[]) => unknown;

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  let handler: Handler | undefined;
  for (const call of vi.mocked(ipcMain.handle).mock.calls) {
    if (call[0] === channel) handler = call[1] as Handler;
  }
  if (!handler) throw new Error(`no handler registered for ${channel}`);
  return handler({}, ...args) as Promise<T>;
}

let sessionsRoot: string;
let meetingsRoot: string;
let broadcasts: string[];
let activeSessionId: string | null;

beforeEach(async () => {
  sessionsRoot = await mkdtemp(join(tmpdir(), "overlay-meetings-ipc-sessions-"));
  meetingsRoot = await mkdtemp(join(tmpdir(), "overlay-meetings-ipc-meetings-"));
  vi.mocked(ipcMain.handle).mockClear();
  broadcasts = [];
  activeSessionId = null;
  vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([
    {
      webContents: { send: (channel: string) => broadcasts.push(channel) },
    } as unknown as InstanceType<typeof BrowserWindow>,
  ]);
  registerMeetingsIpc({
    meetingsRoot,
    sessionsRoot,
    getActiveSessionId: () => activeSessionId,
  });
});

afterEach(async () => {
  await rm(sessionsRoot, { recursive: true, force: true });
  await rm(meetingsRoot, { recursive: true, force: true });
});

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  );

describe("F3: deleting calls never removes the live one", () => {
  it("refuses a batch containing the active session and deletes nothing", async () => {
    const live = await createSession(sessionsRoot, { profileSlug: "p" });
    const old = await createSession(sessionsRoot, { profileSlug: "p" });
    activeSessionId = live.sessionId;

    await expect(
      invoke(IPC_CHANNELS.sessionDelete, [old.sessionId, live.sessionId]),
    ).rejects.toThrow(/active session/);

    expect(await exists(join(sessionsRoot, old.sessionId))).toBe(true);
    expect(await exists(join(sessionsRoot, live.sessionId))).toBe(true);
    expect(broadcasts).toEqual([]);
  });

  it("deletes exactly the given inactive sessions and announces it", async () => {
    const live = await createSession(sessionsRoot, { profileSlug: "p" });
    const a = await createSession(sessionsRoot, { profileSlug: "p" });
    const b = await createSession(sessionsRoot, { profileSlug: "p" });
    const keep = await createSession(sessionsRoot, { profileSlug: "p" });
    activeSessionId = live.sessionId;

    await invoke(IPC_CHANNELS.sessionDelete, [a.sessionId, b.sessionId]);

    const left = (await listSessions(sessionsRoot)).map((s) => s.sessionId).sort();
    expect(left).toEqual([live.sessionId, keep.sessionId].sort());
    expect(broadcasts).toEqual([IPC_CHANNELS.sessionHistoryChanged]);
  });
});

describe("F4: traversal-shaped ids never reach disk", () => {
  it.each(["..", "../x", "a/b", "/etc", "a\\b", ""])("rejects session id %j", async (bad) => {
    const keep = await createSession(sessionsRoot, { profileSlug: "p" });
    await expect(invoke(IPC_CHANNELS.sessionDelete, [keep.sessionId, bad])).rejects.toThrow(
      /valid session ids/,
    );
    await expect(invoke(IPC_CHANNELS.sessionAssignMeeting, [bad], null)).rejects.toThrow(
      /valid session ids/,
    );
    expect(await exists(join(sessionsRoot, keep.sessionId))).toBe(true);
  });

  it.each(["..", "../x", "a/b", "/etc", ""])("rejects thread slug %j", async (bad) => {
    await expect(invoke(IPC_CHANNELS.meetingsDelete, bad)).rejects.toThrow(/thread slug/);
    await expect(invoke(IPC_CHANNELS.meetingsRename, bad, "x")).rejects.toThrow(/thread slug/);
    const a = await createSession(sessionsRoot, { profileSlug: "p" });
    await expect(invoke(IPC_CHANNELS.sessionAssignMeeting, [a.sessionId], bad)).rejects.toThrow(
      /thread slug/,
    );
  });

  it("rejects non-array, empty and non-string shapes", async () => {
    await expect(invoke(IPC_CHANNELS.sessionDelete, "abc")).rejects.toThrow(/array/);
    await expect(invoke(IPC_CHANNELS.sessionDelete, [])).rejects.toThrow(/array/);
    await expect(invoke(IPC_CHANNELS.sessionDelete, [1])).rejects.toThrow(/valid session ids/);
    await expect(invoke(IPC_CHANNELS.meetingsCreate, "  ")).rejects.toThrow(/name/);
    await expect(invoke(IPC_CHANNELS.meetingsCreate, 5)).rejects.toThrow(/name/);
    await expect(invoke(IPC_CHANNELS.meetingsCreate, "x".repeat(500))).rejects.toThrow(/at most/);
  });
});

describe("threads", () => {
  it("create then list returns the thread, and rename keeps the slug", async () => {
    const created = await invoke<MeetingDto>(IPC_CHANNELS.meetingsCreate, "Weekly sync");
    expect(created).toEqual({
      slug: created.slug,
      name: "Weekly sync",
      createdAt: expect.any(Number),
    });
    expect(await invoke<MeetingDto[]>(IPC_CHANNELS.meetingsList)).toEqual([created]);

    const renamed = await invoke<MeetingDto>(IPC_CHANNELS.meetingsRename, created.slug, "Weekly");
    expect(renamed.slug).toBe(created.slug);
    expect(renamed.name).toBe("Weekly");
    expect(broadcasts).toEqual([IPC_CHANNELS.meetingsChanged, IPC_CHANNELS.meetingsChanged]);
  });

  it("assign moves meetingSlug, and null takes the call out again", async () => {
    const thread = await invoke<MeetingDto>(IPC_CHANNELS.meetingsCreate, "Team");
    const a = await createSession(sessionsRoot, { profileSlug: "p" });
    broadcasts.length = 0;

    await invoke(IPC_CHANNELS.sessionAssignMeeting, [a.sessionId], thread.slug);
    expect((await listSessions(sessionsRoot))[0]?.meetingSlug).toBe(thread.slug);

    await invoke(IPC_CHANNELS.sessionAssignMeeting, [a.sessionId], null);
    expect((await listSessions(sessionsRoot))[0]?.meetingSlug).toBeNull();
    expect(broadcasts).toEqual([
      IPC_CHANNELS.sessionHistoryChanged,
      IPC_CHANNELS.sessionHistoryChanged,
    ]);
  });

  it("assigning to a thread that does not exist changes nothing", async () => {
    const a = await createSession(sessionsRoot, { profileSlug: "p" });
    await expect(
      invoke(IPC_CHANNELS.sessionAssignMeeting, [a.sessionId], "ghost"),
    ).rejects.toThrow();
    expect((await listSessions(sessionsRoot))[0]?.meetingSlug ?? null).toBeNull();
  });

  it("deleting a thread keeps every call folder and unassigns them", async () => {
    const thread = await invoke<MeetingDto>(IPC_CHANNELS.meetingsCreate, "Team");
    const a = await createSession(sessionsRoot, { profileSlug: "p" });
    await invoke(IPC_CHANNELS.sessionAssignMeeting, [a.sessionId], thread.slug);
    broadcasts.length = 0;

    await invoke(IPC_CHANNELS.meetingsDelete, thread.slug);

    expect(await exists(join(sessionsRoot, a.sessionId))).toBe(true);
    expect((await listSessions(sessionsRoot))[0]?.meetingSlug).toBeNull();
    expect(await invoke<MeetingDto[]>(IPC_CHANNELS.meetingsList)).toEqual([]);
    expect(broadcasts).toEqual([IPC_CHANNELS.meetingsChanged, IPC_CHANNELS.sessionHistoryChanged]);
  });
});
