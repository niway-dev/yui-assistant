import { ipcMain } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS, type SyncStatusDto } from "@shared/types";
import { registerSyncIpc, type SyncIpcService } from "./sync.ipc";

vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn() },
}));

type Handler = (event: unknown, ...args: unknown[]) => unknown;

function invoke<T>(channel: string, ...args: unknown[]): T {
  let handler: Handler | undefined;
  for (const call of vi.mocked(ipcMain.handle).mock.calls) {
    if (call[0] === channel) handler = call[1] as Handler;
  }
  if (!handler) throw new Error(`no handler registered for ${channel}`);
  return handler({}, ...args) as T;
}

const STATUS: SyncStatusDto = {
  available: true,
  enabled: false,
  bound: true,
  syncing: false,
  lastSyncedAt: null,
  lastError: null,
  cursor: 0,
  conflicts: [],
  excludedProfiles: [],
};

let broadcast: Array<{ channel: string; payload: unknown }>;

beforeEach(() => {
  vi.mocked(ipcMain.handle).mockClear();
  broadcast = [];
});

function service(overrides: Partial<SyncIpcService> = {}): SyncIpcService {
  return {
    getStatus: vi.fn(async () => STATUS),
    setEnabled: vi.fn(async (enabled: boolean) => ({ ...STATUS, enabled })),
    syncNow: vi.fn(async () => STATUS),
    resolveConflict: vi.fn(async () => STATUS),
    deleteRemote: vi.fn(async () => STATUS),
    onChange: vi.fn(() => () => {}),
    ...overrides,
  };
}

describe("sync IPC", () => {
  it("routes each channel to the sync service", async () => {
    const svc = service();
    registerSyncIpc({
      service: svc,
      broadcast: (channel, payload) => broadcast.push({ channel, payload }),
    });

    await expect(invoke(IPC_CHANNELS.syncGetStatus)).resolves.toEqual(STATUS);
    await expect(invoke(IPC_CHANNELS.syncSetEnabled, true)).resolves.toMatchObject({
      enabled: true,
    });
    await expect(invoke(IPC_CHANNELS.syncNow)).resolves.toEqual(STATUS);
    await expect(invoke(IPC_CHANNELS.syncResolveConflict, "conflict-1", "remote")).resolves.toEqual(
      STATUS,
    );
    await expect(invoke(IPC_CHANNELS.syncDeleteRemote)).resolves.toEqual(STATUS);

    expect(svc.setEnabled).toHaveBeenCalledWith(true);
    expect(svc.syncNow).toHaveBeenCalled();
    expect(svc.resolveConflict).toHaveBeenCalledWith("conflict-1", "remote");
    expect(svc.deleteRemote).toHaveBeenCalled();
  });

  it("rejects malformed inputs before calling the service", () => {
    const svc = service();
    registerSyncIpc({ service: svc, broadcast: vi.fn() });
    expect(() => invoke(IPC_CHANNELS.syncSetEnabled, "yes")).toThrow(/boolean/);
    expect(() => invoke(IPC_CHANNELS.syncResolveConflict, 4, "local")).toThrow(/conflict id/);
    expect(() => invoke(IPC_CHANNELS.syncResolveConflict, "c1", "both")).toThrow(
      /'local' or 'remote'/,
    );
    expect(svc.setEnabled).not.toHaveBeenCalled();
    expect(svc.resolveConflict).not.toHaveBeenCalled();
  });

  it("broadcasts every service status change on sync:changed", () => {
    let notify: (status: SyncStatusDto) => void = () => {};
    const svc = service({
      onChange: (next) => {
        notify = next;
        return () => {};
      },
    });
    registerSyncIpc({
      service: svc,
      broadcast: (channel, payload) => broadcast.push({ channel, payload }),
    });
    notify({ ...STATUS, enabled: true });
    expect(broadcast).toEqual([
      { channel: IPC_CHANNELS.syncChanged, payload: { ...STATUS, enabled: true } },
    ]);
  });
});
