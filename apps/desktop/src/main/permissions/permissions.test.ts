import { desktopCapturer, shell, systemPreferences } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkPermissions, openSystemSettings, requestPermission } from "./permissions";

/**
 * `permissions.ts`, like `global-shortcuts.ts`, has to call live Electron
 * APIs (`systemPreferences.askForMediaAccess`'s real prompt, `shell.openExternal`'s
 * real deep-link) — there is no way to express "prompt if you can, otherwise
 * open Settings" as inert data. Mocking the `electron` module is this
 * repository's established way to unit-test that kind of file without a live
 * Electron process (see `global-shortcuts.test.ts`'s own comment).
 */
vi.mock("electron", () => ({
  systemPreferences: {
    getMediaAccessStatus: vi.fn(),
    askForMediaAccess: vi.fn(),
  },
  desktopCapturer: {
    getSources: vi.fn(),
  },
  shell: {
    openExternal: vi.fn(),
  },
}));

const mockGetMediaAccessStatus = vi.mocked(systemPreferences.getMediaAccessStatus);
const mockAskForMediaAccess = vi.mocked(systemPreferences.askForMediaAccess);
const mockGetSources = vi.mocked(desktopCapturer.getSources);
const mockOpenExternal = vi.mocked(shell.openExternal);

function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, "platform", { value: platform, configurable: true });
}

const REAL_PLATFORM = process.platform;

describe("permissions (live Electron wiring)", () => {
  beforeEach(() => {
    mockGetMediaAccessStatus.mockReset().mockReturnValue("granted");
    mockAskForMediaAccess.mockReset().mockResolvedValue(true);
    mockGetSources.mockReset().mockResolvedValue([]);
    mockOpenExternal.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    setPlatform(REAL_PLATFORM);
  });

  describe("checkPermissions", () => {
    it("reads both kinds from systemPreferences on macOS", () => {
      setPlatform("darwin");
      mockGetMediaAccessStatus.mockImplementation((kind) =>
        kind === "screen" ? "denied" : "granted",
      );

      expect(checkPermissions()).toEqual({ microphone: "granted", screen: "denied" });
    });
  });

  describe("requestPermission", () => {
    it("does nothing and returns immediately when already granted", async () => {
      setPlatform("darwin");
      mockGetMediaAccessStatus.mockReturnValue("granted");

      const result = await requestPermission("microphone");

      expect(result.microphone).toBe("granted");
      expect(mockAskForMediaAccess).not.toHaveBeenCalled();
      expect(mockOpenExternal).not.toHaveBeenCalled();
    });

    it("macOS + microphone + not-determined: prompts natively via askForMediaAccess", async () => {
      setPlatform("darwin");
      mockGetMediaAccessStatus.mockReturnValueOnce("not-determined").mockReturnValue("granted");

      await requestPermission("microphone");

      expect(mockAskForMediaAccess).toHaveBeenCalledWith("microphone");
      expect(mockOpenExternal).not.toHaveBeenCalled();
    });

    it("macOS + microphone + already denied: never prompts, deep-links System Settings instead", async () => {
      setPlatform("darwin");
      mockGetMediaAccessStatus.mockReturnValue("denied");

      const result = await requestPermission("microphone");

      expect(mockAskForMediaAccess).not.toHaveBeenCalled();
      expect(mockOpenExternal).toHaveBeenCalledWith(
        "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
      );
      expect(result.microphone).toBe("denied");
    });

    it("macOS + screen + not-determined: nudges via a minimal desktopCapturer enumeration, never askForMediaAccess", async () => {
      setPlatform("darwin");
      mockGetMediaAccessStatus.mockReturnValueOnce("not-determined").mockReturnValue("granted");

      await requestPermission("screen");

      expect(mockGetSources).toHaveBeenCalledWith({
        types: ["screen"],
        thumbnailSize: { width: 1, height: 1 },
      });
      expect(mockAskForMediaAccess).not.toHaveBeenCalled();
    });

    it("Windows + microphone + denied: deep-links the ms-settings pane, never prompts", async () => {
      setPlatform("win32");
      mockGetMediaAccessStatus.mockReturnValue("denied");

      await requestPermission("microphone");

      expect(mockAskForMediaAccess).not.toHaveBeenCalled();
      expect(mockOpenExternal).toHaveBeenCalledWith("ms-settings:privacy-microphone");
    });

    it("Windows + screen: never gated, so it is already granted and nothing happens", async () => {
      setPlatform("win32");
      mockGetMediaAccessStatus.mockReturnValue("denied"); // ignored for screen on Windows

      const result = await requestPermission("screen");

      expect(result.screen).toBe("granted");
      expect(mockOpenExternal).not.toHaveBeenCalled();
    });

    it("swallows a thrown error from the attempt and still returns the re-read status", async () => {
      setPlatform("darwin");
      mockGetMediaAccessStatus.mockReturnValueOnce("not-determined").mockReturnValue("denied");
      mockAskForMediaAccess.mockRejectedValue(new Error("boom"));

      await expect(requestPermission("microphone")).resolves.toEqual({
        microphone: "denied",
        screen: "denied",
      });
    });
  });

  describe("openSystemSettings", () => {
    it("opens the platform's deep-link pane for the kind", async () => {
      setPlatform("darwin");
      await openSystemSettings("screen");
      expect(mockOpenExternal).toHaveBeenCalledWith(
        "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
      );
    });

    it("is a no-op when this platform has no pane for the kind", async () => {
      setPlatform("win32");
      await openSystemSettings("screen");
      expect(mockOpenExternal).not.toHaveBeenCalled();
    });
  });
});
