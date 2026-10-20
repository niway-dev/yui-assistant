import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS } from "@shared/types";
import { createAutoUpdater, type UpdaterPort } from "./auto-updater";

vi.mock("../observability/log", () => ({ log: vi.fn(), logError: vi.fn() }));

class FakeUpdater extends EventEmitter implements UpdaterPort {
  autoDownload = false;
  autoInstallOnAppQuit = false;
  checkForUpdates = vi.fn(async () => null);
  quitAndInstall = vi.fn();
}

function setup(overrides: { isPackaged?: boolean; sessionActive?: boolean } = {}) {
  const updater = new FakeUpdater();
  const broadcast = vi.fn();
  let sessionActive = overrides.sessionActive ?? false;
  let onFocus: (() => void) | null = null;
  const subject = createAutoUpdater({
    updater,
    isPackaged: overrides.isPackaged ?? true,
    isSessionActive: () => sessionActive,
    broadcast,
    onWindowFocus: (listener) => {
      onFocus = listener;
    },
    scheduleEvery: vi.fn(),
  });
  return {
    updater,
    broadcast,
    subject,
    focus: () => onFocus?.(),
    setSessionActive: (value: boolean) => {
      sessionActive = value;
    },
  };
}

describe("createAutoUpdater (ADR-0061)", () => {
  it("does nothing in an unpackaged app: no check, status stays idle", async () => {
    const { updater, subject } = setup({ isPackaged: false });
    subject.start();
    expect(updater.checkForUpdates).not.toHaveBeenCalled();
    expect(subject.checkNow()).toEqual({ state: "idle" });
  });

  it("downloads in the background and installs on quit, then checks once at start", () => {
    const { updater, subject } = setup();
    subject.start();
    expect(updater.autoDownload).toBe(true);
    expect(updater.autoInstallOnAppQuit).toBe(true);
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  });

  it("folds every updater event into the status and broadcasts it to every window", () => {
    const { updater, subject, broadcast } = setup();
    subject.start();
    updater.emit("update-available", { version: "0.3.0" });
    updater.emit("download-progress", { percent: 41.6 });
    expect(subject.getStatus()).toEqual({ state: "downloading", version: "0.3.0", percent: 42 });
    updater.emit("update-downloaded", { version: "0.3.0" });
    expect(subject.getStatus()).toEqual({ state: "ready", version: "0.3.0" });
    expect(broadcast).toHaveBeenLastCalledWith(IPC_CHANNELS.updatesStatusChanged, {
      state: "ready",
      version: "0.3.0",
    });
  });

  it("turns a rejected check into an error status instead of throwing", async () => {
    const { updater, subject } = setup();
    updater.checkForUpdates.mockRejectedValueOnce(new Error("offline"));
    subject.start();
    await vi.waitFor(() => expect(subject.getStatus().state).toBe("error"));
  });

  it("refuses a second check while one is in flight", () => {
    const { updater, subject } = setup();
    subject.start();
    subject.checkNow();
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  });

  it("never installs while a session runs, and installs once it has ended", () => {
    const { updater, subject, setSessionActive } = setup({ sessionActive: true });
    subject.start();
    updater.emit("update-downloaded", { version: "0.3.0" });

    expect(subject.install()).toBe(false);
    expect(updater.quitAndInstall).not.toHaveBeenCalled();

    setSessionActive(false);
    expect(subject.install()).toBe(true);
    expect(updater.quitAndInstall).toHaveBeenCalledTimes(1);
  });

  it("refuses to install when no build is ready", () => {
    const { updater, subject } = setup();
    subject.start();
    expect(subject.install()).toBe(false);
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
  });

  it("checks again on focus only after the throttle window", () => {
    const { updater, subject, focus } = setup();
    subject.start();
    updater.emit("update-not-available", {});
    focus();
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  });
});
