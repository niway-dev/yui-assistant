import { BrowserWindow, ipcMain } from "electron";
import { IPC_CHANNELS, type AccountSnapshot } from "@shared/types";
import { isAccountWebTarget, type AccountService } from "../account/account-service";

export interface RegisterAccountIpcOptions {
  service: AccountService;
}

/**
 * The Yui account (docs/adr/0051-desktop-account-via-browser-sign-in.md).
 *
 * Every change of the service is broadcast as `account:changed` to all
 * windows, whoever caused it (a click, the deep link, a timer expiring, a
 * refresh). The renderer sends only an enum value or the code it pasted;
 * `account:open-web` never takes a URL, so the renderer cannot make main open an
 * arbitrary address, and no channel ever carries the session token.
 */
export function registerAccountIpc({ service }: RegisterAccountIpcOptions): void {
  service.onChange((snapshot: AccountSnapshot) => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(IPC_CHANNELS.accountChanged, snapshot);
    }
  });

  ipcMain.handle(IPC_CHANNELS.accountGet, () => service.get());
  ipcMain.handle(IPC_CHANNELS.accountStartSignIn, () => service.startSignIn());
  ipcMain.handle(IPC_CHANNELS.accountUseCode, (_event, rawCode: unknown) => {
    if (typeof rawCode !== "string") throw new Error("account:use-code: expected a string");
    return service.useCode(rawCode);
  });
  ipcMain.handle(IPC_CHANNELS.accountCancelSignIn, () => service.cancelSignIn());
  ipcMain.handle(IPC_CHANNELS.accountSignOut, () => service.signOut());

  ipcMain.handle(IPC_CHANNELS.accountOpenWeb, (_event, rawTarget: unknown): void => {
    if (!isAccountWebTarget(rawTarget)) {
      throw new Error("account:open-web: unknown target");
    }
    service.openWeb(rawTarget);
  });
}
