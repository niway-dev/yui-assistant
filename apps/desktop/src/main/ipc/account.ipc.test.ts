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
  canKeepSignIn: true,
};

let sent: Array<{ channel: string; payload: unknown }>;
let changeListener: ((snapshot: AccountSnapshot) => void) | null;

function makeService(overrides: Partial<AccountService> = {}): AccountService {
  return {
    get: vi.fn(() => SIGNED_OUT),
    startSignIn: vi.fn(async () => SIGNED_OUT),
    useCode: vi.fn(async () => SIGNED_OUT),
    handleCallback: vi.fn(async () => SIGNED_OUT),
    cancelSignIn: vi.fn(() => SIGNED_OUT),
    signOut: vi.fn(async () => SIGNED_OUT),
    refresh: vi.fn(async () => {}),
    openWeb: vi.fn(),
    onChange: (listener) => {
      changeListener = listener;
      return () => {};
    },
    trialAccount: vi.fn(() => null),
    onTrialChange: vi.fn(() => () => {}),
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
    invoke(IPC_CHANNELS.accountUseCode, "pasted-code");
    invoke(IPC_CHANNELS.accountCancelSignIn);
    invoke(IPC_CHANNELS.accountSignOut);
    invoke(IPC_CHANNELS.accountOpenWeb, "manage");
    expect(service.startSignIn).toHaveBeenCalled();
    expect(service.useCode).toHaveBeenCalledWith("pasted-code");
    expect(service.cancelSignIn).toHaveBeenCalled();
    expect(service.signOut).toHaveBeenCalled();
    expect(service.openWeb).toHaveBeenCalledWith("manage");
  });

  it("broadcasts account:changed to every window on each service change", () => {
    registerAccountIpc({ service: makeService() });
    changeListener?.(SIGNED_OUT);
    expect(sent).toEqual([{ channel: IPC_CHANNELS.accountChanged, payload: SIGNED_OUT }]);
  });

  it("rejects an unknown web target, and a code that is not a string", () => {
    const service = makeService();
    registerAccountIpc({ service });
    expect(() => invoke(IPC_CHANNELS.accountOpenWeb, "https://evil.example")).toThrow();
    expect(() => invoke(IPC_CHANNELS.accountOpenWeb, "top-up")).toThrow();
    expect(() => invoke(IPC_CHANNELS.accountUseCode, { token: "x" })).toThrow();
    expect(service.openWeb).not.toHaveBeenCalled();
    expect(service.useCode).not.toHaveBeenCalled();
  });

  it("has no demo channel left", () => {
    expect(Object.keys(IPC_CHANNELS).filter((key) => key.toLowerCase().includes("demo"))).toEqual(
      [],
    );
  });
});
