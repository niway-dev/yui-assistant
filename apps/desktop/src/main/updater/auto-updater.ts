import { IPC_CHANNELS, type UpdateStatus } from "@shared/types";
import {
  canStartCheck,
  nextUpdateStatus,
  shouldCheckOnFocus,
  type UpdaterEvent,
} from "@shared/updater-state";
import { log, logError } from "../observability/log";

/** Every six hours while running, the fallback behind launch, focus and the manual button. */
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** The slice of electron-updater's `autoUpdater` this module drives. Injected so tests never package the app. */
export interface UpdaterPort {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  checkForUpdates(): Promise<unknown>;
  quitAndInstall(): void;
  on(event: "checking-for-update" | "update-not-available", listener: () => void): unknown;
  on(
    event: "update-available" | "update-downloaded",
    listener: (info: { version: string }) => void,
  ): unknown;
  on(event: "download-progress", listener: (progress: { percent: number }) => void): unknown;
  on(event: "error", listener: (error: unknown) => void): unknown;
}

export interface AutoUpdaterOptions {
  updater: UpdaterPort;
  /** `app.isPackaged`. electron-updater needs a packaged `app-update.yml`, so a dev build stays inert. */
  isPackaged: boolean;
  /** A restart ends the live call, so installing is refused while a session runs. */
  isSessionActive: () => boolean;
  /** main -> every window. */
  broadcast: (channel: string, payload: unknown) => void;
  onWindowFocus: (listener: () => void) => void;
  scheduleEvery: (listener: () => void, ms: number) => void;
}

/**
 * The auto-update subsystem (ADR-0061), Kaipu Record's `main/updater/auto-updater.ts`
 * adapted to Yui: background download, a "Restart to update" action, and install on
 * quit. Four triggers: launch, a window regaining focus after the throttle window,
 * the six-hour timer, and the manual button. Errors become an `error` status, never
 * a throw. Yui's own rule: never install while a session runs — the downloaded build
 * waits, and `autoInstallOnAppQuit` applies it whenever the person quits.
 */
export function createAutoUpdater(options: AutoUpdaterOptions) {
  const { updater } = options;
  let status: UpdateStatus = { state: "idle" };
  let lastCheckStartedAt: number | null = null;

  function apply(event: UpdaterEvent): void {
    const next = nextUpdateStatus(status, event);
    if (next === status) return;
    status = next;
    options.broadcast(IPC_CHANNELS.updatesStatusChanged, status);
  }

  /** The version a download belongs to. Only `available`/`downloading` carry one. */
  function inFlightVersion(): string | null {
    if (status.state === "available" || status.state === "downloading") return status.version;
    return null;
  }

  function startCheck(): void {
    lastCheckStartedAt = Date.now();
    apply({ type: "check-started" });
    // `checkForUpdates` rejects on network failures; the `error` event does not
    // always fire for them, so the rejection is folded in here too.
    void updater.checkForUpdates().catch((error: unknown) => {
      logError("updates.check", error);
      apply({ type: "error", message: errorMessage(error), at: Date.now() });
    });
  }

  return {
    start(): void {
      if (!options.isPackaged) return;
      updater.autoDownload = true;
      updater.autoInstallOnAppQuit = true;

      updater.on("checking-for-update", () => apply({ type: "check-started" }));
      updater.on("update-available", (info: { version: string }) =>
        apply({ type: "available", version: info.version, at: Date.now() }),
      );
      updater.on("update-not-available", () => apply({ type: "not-available", at: Date.now() }));
      updater.on("download-progress", (progress: { percent: number }) => {
        const version = inFlightVersion();
        if (version) apply({ type: "progress", version, percent: progress.percent });
      });
      updater.on("update-downloaded", (info: { version: string }) => {
        log("info", "updates.downloaded", { version: info.version });
        apply({ type: "downloaded", version: info.version });
      });
      updater.on("error", (error: unknown) => {
        logError("updates.updater", error);
        apply({ type: "error", message: errorMessage(error), at: Date.now() });
      });

      startCheck();
      options.scheduleEvery(startCheck, CHECK_INTERVAL_MS);
      options.onWindowFocus(() => {
        if (!shouldCheckOnFocus(lastCheckStartedAt, Date.now())) return;
        if (!canStartCheck(status)) return;
        startCheck();
      });
    },

    /** The last known status, for renderers that mount after an event fired. */
    getStatus(): UpdateStatus {
      return status;
    },

    /** Runs a check now, or returns the current status untouched when one may not start. */
    checkNow(): UpdateStatus {
      if (!options.isPackaged || !canStartCheck(status)) return status;
      startCheck();
      return status;
    },

    /** Quits and installs a downloaded build. `false` while a session runs or nothing is ready. */
    install(): boolean {
      if (status.state !== "ready" || options.isSessionActive()) return false;
      updater.quitAndInstall();
      return true;
    },
  };
}

export type AutoUpdater = ReturnType<typeof createAutoUpdater>;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
