/**
 * Every IPC channel the app uses, in one place. The main process registers
 * these names (`src/main/ipc/*`) and the preload bridge (`src/preload`)
 * consumes the very same object, so a typo shows up as a type error rather
 * than a silently dead handler — see `general-knowledge/desktop/ipc-contract.md`,
 * the pattern this file follows.
 */
export const IPC_CHANNELS = {
  appGetVersion: "app:get-version",
  settingsGet: "settings:get",
  settingsUpdate: "settings:update",
  /** main -> renderer, broadcast whenever settings change (e.g. from the tray). */
  settingsChanged: "settings:changed",
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];
