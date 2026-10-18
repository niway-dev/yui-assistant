import { BrowserWindow, ipcMain } from "electron";
import { IPC_CHANNELS, type AccountSnapshot } from "@shared/types";
import {
  isAccountDemoOutcome,
  isAccountWebTarget,
  type AccountService,
} from "../account/account-service";

export interface RegisterAccountIpcOptions {
  service: AccountService;
}

/**
 * The Yui account (docs/adr/0051-desktop-account-via-browser-sign-in.md).
 *
 * Every change of the service is broadcast as `account:changed` to all
 * windows, whoever caused it (a click, a timer expiring, a demo outcome).
 * The renderer sends only an enum value; `account:open-web` never takes a URL,
 * so the renderer cannot make main open an arbitrary address.
 */
export function registerAccountIpc({ service }: RegisterAccountIpcOptions): void {
  service.onChange((snapshot: AccountSnapshot) => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(IPC_CHANNELS.accountChanged, snapshot);
    }
  });

  ipcMain.handle(IPC_CHANNELS.accountGet, () => service.get());
  ipcMain.handle(IPC_CHANNELS.accountStartSignIn, () => service.startSignIn());
  ipcMain.handle(IPC_CHANNELS.accountUseCode, () => service.useCode());
  ipcMain.handle(IPC_CHANNELS.accountCancelSignIn, () => service.cancelSignIn());
  ipcMain.handle(IPC_CHANNELS.accountSignOut, () => service.signOut());

  ipcMain.handle(IPC_CHANNELS.accountOpenWeb, (_event, rawTarget: unknown): void => {
    if (!isAccountWebTarget(rawTarget)) {
      throw new Error("account:open-web: unknown target");
    }
    service.openWeb(rawTarget);
  });

  ipcMain.handle(IPC_CHANNELS.accountDemo, (_event, rawOutcome: unknown): AccountSnapshot => {
    if (!service.simulated || !service.demo) {
      throw new Error("account:demo: only available on the simulated account");
    }
    if (!isAccountDemoOutcome(rawOutcome)) {
      throw new Error("account:demo: unknown outcome");
    }
    return service.demo(rawOutcome);
  });
}
