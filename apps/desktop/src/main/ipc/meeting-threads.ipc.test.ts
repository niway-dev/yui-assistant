import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSession } from "@invisible-assistant/overlay-core/session-store";
import { ipcMain } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS, type MeetingThread, type MeetingThreadResult } from "@shared/types";
import { MeetingThreadStore } from "../meeting-threads/meeting-thread-store";
import { registerMeetingThreadsIpc } from "./meeting-threads.ipc";

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

type Handler = (event: unknown, ...args: unknown[]) => unknown;

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const call = vi.mocked(ipcMain.handle).mock.calls.find((candidate) => candidate[0] === channel);
  if (!call) throw new Error(`no handler registered for ${channel}`);
  return (call[1] as Handler)({}, ...args) as Promise<T>;
}

let root: string;
let sessionsRoot: string;
let broadcasts: string[];

beforeEach(async () => {
  vi.mocked(ipcMain.handle).mockClear();
  root = await mkdtemp(join(tmpdir(), "meeting-threads-ipc-"));
  sessionsRoot = join(root, "sessions");
  broadcasts = [];
  registerMeetingThreadsIpc({
    store: new MeetingThreadStore({
      threadsRoot: join(root, "meeting-threads"),
      sessionsRoot,
      currentSessionId: () => null,
    }),
    broadcast: (channel) => broadcasts.push(channel),
  });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function create(name: string): Promise<MeetingThread> {
  const result = await invoke<MeetingThreadResult<MeetingThread>>(
    IPC_CHANNELS.meetingThreadsCreate,
    { name, defaultProfileSlug: null },
  );
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

describe("registerMeetingThreadsIpc", () => {
  it("creates and lists threads, announcing each change", async () => {
    const thread = await create("Acme renewal");
    expect(await invoke(IPC_CHANNELS.meetingThreadsList)).toEqual([thread]);
    expect(broadcasts).toEqual([IPC_CHANNELS.meetingThreadsChanged]);
  });

  it("answers invalid input with an error instead of touching disk, and announces nothing", async () => {
    expect(await invoke(IPC_CHANNELS.meetingThreadsCreate, { name: 3 })).toMatchObject({
      ok: false,
      error: { kind: "invalid" },
    });
    expect(
      await invoke(IPC_CHANNELS.meetingThreadsEdit, "../escape", { type: "rename", name: "x" }),
    ).toMatchObject({ ok: false, error: { kind: "invalid" } });
    const thread = await create("Acme");
    broadcasts = [];
    expect(
      await invoke(IPC_CHANNELS.meetingThreadsEdit, thread.id, { type: "drop-table" }),
    ).toMatchObject({ ok: false, error: { kind: "invalid" } });
    expect(
      await invoke(IPC_CHANNELS.meetingThreadsAssignSession, "../../etc", thread.id),
    ).toMatchObject({ ok: false, error: { kind: "invalid" } });
    expect(
      await invoke(IPC_CHANNELS.meetingThreadsSetProfileDefault, "../x", thread.id),
    ).toMatchObject({ ok: false, error: { kind: "invalid" } });
    expect(broadcasts).toEqual([]);
  });

  it("edits a thread and assigns a stored session to it", async () => {
    const thread = await create("Acme");
    const { sessionId } = await createSession(sessionsRoot, { profileSlug: "sales" });
    const edited = await invoke<MeetingThreadResult<MeetingThread>>(
      IPC_CHANNELS.meetingThreadsEdit,
      thread.id,
      {
        type: "add-item",
        kind: "commitment",
        text: "Send the proposal",
        sourceSessionId: sessionId,
      },
    );
    expect(edited.ok && edited.value.commitments[0]?.text).toBe("Send the proposal");
    expect(
      await invoke(IPC_CHANNELS.meetingThreadsAssignSession, sessionId, thread.id),
    ).toMatchObject({ ok: true, value: { threadId: thread.id } });
  });

  it("sets and reads a profile's default thread", async () => {
    const thread = await create("Weekly with Tom");
    await invoke(IPC_CHANNELS.meetingThreadsSetProfileDefault, "one-on-one", thread.id);
    expect(await invoke(IPC_CHANNELS.meetingThreadsGetProfileDefaults)).toEqual({
      "one-on-one": thread.id,
    });
  });
});
