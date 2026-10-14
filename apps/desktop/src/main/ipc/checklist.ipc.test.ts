import { ipcMain } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS, type ChecklistItem } from "@shared/types";
import type { SessionChecklistStore } from "../checklist/session-checklist-store";
import { registerChecklistIpc } from "./checklist.ipc";

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

type Handler = (event: unknown, ...args: unknown[]) => unknown;

function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  for (const call of vi.mocked(ipcMain.handle).mock.calls) {
    if (call[0] === channel) return (call[1] as Handler)({}, ...args) as Promise<T>;
  }
  throw new Error(`no handler registered for ${channel}`);
}

const ITEMS: ChecklistItem[] = [{ id: "p-1", text: "One", done: true, source: "profile" }];
const SESSION_ID = "2026-10-14T10-00-00-000Z-abc123";

function setup(overrides: Partial<Record<"get" | "toggle" | "add", unknown>> = {}) {
  const store = {
    get: vi.fn().mockResolvedValue(ITEMS),
    toggle: vi.fn().mockResolvedValue(ITEMS),
    add: vi.fn().mockResolvedValue(ITEMS),
    ...overrides,
  };
  const broadcast = vi.fn();
  registerChecklistIpc({ store: store as unknown as SessionChecklistStore, broadcast });
  return { store, broadcast };
}

beforeEach(() => {
  vi.mocked(ipcMain.handle).mockClear();
});

describe("checklist IPC", () => {
  it("get answers with the session's snapshot and does not broadcast", async () => {
    const { broadcast } = setup();

    expect(await invoke(IPC_CHANNELS.checklistGet, SESSION_ID)).toEqual({
      sessionId: SESSION_ID,
      items: ITEMS,
    });
    expect(broadcast).not.toHaveBeenCalled();
  });

  it("get answers null for an unknown session", async () => {
    setup({ get: vi.fn().mockResolvedValue(null) });

    expect(await invoke(IPC_CHANNELS.checklistGet, SESSION_ID)).toBeNull();
  });

  it("toggle changes the item, answers with the snapshot and broadcasts it to every window", async () => {
    const { store, broadcast } = setup();

    const result = await invoke(IPC_CHANNELS.checklistToggle, SESSION_ID, "p-1");

    expect(store.toggle).toHaveBeenCalledWith(SESSION_ID, "p-1");
    expect(result).toEqual({ sessionId: SESSION_ID, items: ITEMS });
    expect(broadcast).toHaveBeenCalledWith(IPC_CHANNELS.checklistChanged, {
      sessionId: SESSION_ID,
      items: ITEMS,
    });
  });

  it("add hands the text to the store and broadcasts", async () => {
    const { store, broadcast } = setup();

    await invoke(IPC_CHANNELS.checklistAdd, SESSION_ID, "A reminder");

    expect(store.add).toHaveBeenCalledWith(SESSION_ID, "A reminder");
    expect(broadcast).toHaveBeenCalledTimes(1);
  });

  it("does not broadcast for a session that does not exist", async () => {
    const { broadcast } = setup({ toggle: vi.fn().mockResolvedValue(null) });

    expect(await invoke(IPC_CHANNELS.checklistToggle, SESSION_ID, "p-1")).toBeNull();
    expect(broadcast).not.toHaveBeenCalled();
  });

  it.each([
    [IPC_CHANNELS.checklistGet, [42]],
    [IPC_CHANNELS.checklistGet, ["../../etc"]],
    [IPC_CHANNELS.checklistGet, ["a/b"]],
    [IPC_CHANNELS.checklistGet, [""]],
    [IPC_CHANNELS.checklistToggle, [SESSION_ID]],
    [IPC_CHANNELS.checklistToggle, [SESSION_ID, 7]],
    [IPC_CHANNELS.checklistToggle, ["..", "p-1"]],
    [IPC_CHANNELS.checklistAdd, [SESSION_ID, { text: "x" }]],
    [IPC_CHANNELS.checklistAdd, [null, "x"]],
  ])("rejects a malformed payload on %s without touching the store", async (channel, args) => {
    const { store, broadcast } = setup();

    await expect(invoke(channel, ...args)).rejects.toThrow(/expects/);
    expect(store.get).not.toHaveBeenCalled();
    expect(store.toggle).not.toHaveBeenCalled();
    expect(store.add).not.toHaveBeenCalled();
    expect(broadcast).not.toHaveBeenCalled();
  });
});
