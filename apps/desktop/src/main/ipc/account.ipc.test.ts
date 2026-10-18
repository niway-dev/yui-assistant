import { BrowserWindow, ipcMain } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS, type AccountSnapshot } from "@shared/types";
import type { AccountService } from "../account/account-service";
import { registerAccountIpc } from "./account.ipc";

vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn() },
  BrowserWindow: { getAllWindows: vi.fn() },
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

const SIGNED_OUT: AccountSnapshot = {
  state: { status: "signed-out", lastFailure: null },
  simulated: true,
};

let sent: Array<{ channel: string; payload: unknown }>;
let changeListener: ((snapshot: AccountSnapshot) => void) | null;

function makeService(overrides: Partial<AccountService> = {}): AccountService {
  return {
    simulated: true,
    get: vi.fn(() => SIGNED_OUT),
    startSignIn: vi.fn(() => SIGNED_OUT),
    useCode: vi.fn(() => SIGNED_OUT),
    cancelSignIn: vi.fn(() => SIGNED_OUT),
    signOut: vi.fn(() => SIGNED_OUT),
    openWeb: vi.fn(),
    demo: vi.fn(() => SIGNED_OUT),
    onChange: (listener) => {
      changeListener = listener;
      return () => {};
    },
    ...overrides,
  };
}

beforeEach(() => {
  vi.mocked(ipcMain.handle).mockClear();
  sent = [];
  changeListener = null;
  vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([
    {
      webContents: {
        send: (channel: string, payload: unknown) => sent.push({ channel, payload }),
      },
    } as unknown as InstanceType<typeof BrowserWindow>,
  ]);
});

describe("account IPC", () => {
  it("routes each channel to the service", async () => {
    const service = makeService();
    registerAccountIpc({ service });
    expect(invoke(IPC_CHANNELS.accountGet)).toEqual(SIGNED_OUT);
    invoke(IPC_CHANNELS.accountStartSignIn);
    invoke(IPC_CHANNELS.accountUseCode);
    invoke(IPC_CHANNELS.accountCancelSignIn);
    invoke(IPC_CHANNELS.accountSignOut);
    invoke(IPC_CHANNELS.accountOpenWeb, "top-up");
    invoke(IPC_CHANNELS.accountDemo, "authorize");
    expect(service.startSignIn).toHaveBeenCalled();
    expect(service.useCode).toHaveBeenCalled();
    expect(service.cancelSignIn).toHaveBeenCalled();
    expect(service.signOut).toHaveBeenCalled();
    expect(service.openWeb).toHaveBeenCalledWith("top-up");
    expect(service.demo).toHaveBeenCalledWith("authorize");
  });

  it("broadcasts account:changed to every window on each service change", () => {
    registerAccountIpc({ service: makeService() });
    changeListener?.(SIGNED_OUT);
    expect(sent).toEqual([{ channel: IPC_CHANNELS.accountChanged, payload: SIGNED_OUT }]);
  });

  it("rejects an unknown web target and an unknown demo outcome", () => {
    const service = makeService();
    registerAccountIpc({ service });
    expect(() => invoke(IPC_CHANNELS.accountOpenWeb, "https://evil.example")).toThrow();
    expect(() => invoke(IPC_CHANNELS.accountDemo, "nope")).toThrow();
    expect(service.openWeb).not.toHaveBeenCalled();
    expect(service.demo).not.toHaveBeenCalled();
  });

  it("rejects account:demo when the service is not simulated", () => {
    const service = makeService({ simulated: false });
    registerAccountIpc({ service });
    expect(() => invoke(IPC_CHANNELS.accountDemo, "authorize")).toThrow(/simulated/);
    expect(service.demo).not.toHaveBeenCalled();
  });
});
