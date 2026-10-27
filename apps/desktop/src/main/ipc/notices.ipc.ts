import { ipcMain } from "electron";
import { IPC_CHANNELS } from "@shared/types";
import { readThirdPartyNotices, type NoticesLocation } from "../notices/third-party-notices";

/** The Licenses page's text. The renderer sends no path; main decides where to read. */
export function registerNoticesIpc(location: () => NoticesLocation): void {
  ipcMain.handle(IPC_CHANNELS.noticesGet, async (): Promise<string | null> => {
    try {
      return await readThirdPartyNotices(location());
    } catch (error) {
      console.error("failed to read the third-party notices", error);
      throw error;
    }
  });
}
