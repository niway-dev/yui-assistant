import type { ReactNode } from "react";
import { fireEvent, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hydrateSettings } from "@renderer/app/settings-store";
import { installFakeApi } from "@renderer/test/fake-api";
import { DEFAULT_SETTINGS } from "@renderer/test/render";
import { captureEngine } from "./capture-engine";
import { useCapture } from "./use-capture";

// The engine loads the PCM tap worklet by URL; there is no worklet scope
// under jsdom. Nothing here starts capture, but the import still has to
// resolve to a string.
vi.mock("./pcm-tap.worklet?worker&url", () => ({ default: "worklet.js" }));

/** `useCapture` reads the audio mode and display from settings, and nothing else. */
hydrateSettings(DEFAULT_SETTINGS);

function Providers({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

// The engine is a module singleton that outlives the component (spec §9), so
// each test releases it rather than relying on unmount.
afterEach(() => {
  vi.restoreAllMocks();
  captureEngine.stop();
});

/**
 * The permission re-check `useCapture` mounts.
 *
 * A grant or a revoke made in System Settings never notifies this app —
 * Electron/macOS expose no such event — so the hook re-reads the real status
 * on mount and on every window `focus`. "The user left to change a permission
 * and came back" is exactly what a refocus means here, and it is the only
 * signal this app gets. This was covered by the deleted capture card's own
 * tests; it belongs to the hook, so it is tested on the hook now.
 */
describe("useCapture permission re-check", () => {
  it("reads the real status on mount, so a denied channel reads denied before anything starts", async () => {
    installFakeApi({ permissionStatus: { microphone: "granted", screen: "denied" } });

    const { result } = renderHook(() => useCapture(), { wrapper: Providers });

    await waitFor(() => expect(result.current.captureState.system).toBe("denied"));
    // The two channels stay independent — a denied screen never drags the
    // still-granted microphone down with it.
    expect(result.current.captureState.mic).toBe("available");
  });

  it("picks up a grant made outside the app when the window regains focus", async () => {
    const state = installFakeApi({ permissionStatus: { microphone: "granted", screen: "denied" } });

    const { result } = renderHook(() => useCapture(), { wrapper: Providers });
    await waitFor(() => expect(result.current.captureState.system).toBe("denied"));

    // Granted in System Settings: nothing inside this window changed, so only
    // a fresh check on refocus can see it.
    state.permissionStatus = { ...state.permissionStatus, screen: "granted" };
    fireEvent(window, new Event("focus"));

    await waitFor(() => expect(result.current.captureState.system).toBe("available"));
  });

  it("stops re-checking once the component is gone", async () => {
    installFakeApi();
    const refresh = vi.spyOn(captureEngine, "refreshPermissions");

    const { unmount } = renderHook(() => useCapture(), { wrapper: Providers });
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));

    unmount();
    fireEvent(window, new Event("focus"));

    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

/** The default microphone chosen in setup is the first pin of a call (spec: setup wizard, Audio). */
describe("useCapture default microphone", () => {
  function listInputs(ids: string[]): void {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        enumerateDevices: async () =>
          ids.map((deviceId) => ({
            kind: "audioinput",
            deviceId,
            label: deviceId,
            groupId: `g-${deviceId}`,
          })),
      },
    });
  }

  async function startWith(saved: string | null): Promise<string | null | undefined> {
    installFakeApi();
    hydrateSettings({ ...DEFAULT_SETTINGS, microphoneDeviceId: saved });
    const start = vi.spyOn(captureEngine, "start").mockResolvedValue(undefined);
    const { result } = renderHook(() => useCapture(), { wrapper: Providers });
    await result.current.start();
    return start.mock.calls[0]![0].micDeviceId;
  }

  afterEach(() => hydrateSettings(DEFAULT_SETTINGS));

  it("starts capture pinned to the saved microphone when it is plugged in", async () => {
    listInputs(["built-in", "usb-mic-1"]);

    expect(await startWith("usb-mic-1")).toBe("usb-mic-1");
  });

  it("takes the system default when the saved microphone is not plugged in", async () => {
    listInputs(["built-in"]);

    expect(await startWith("usb-mic-1")).toBeNull();
  });

  it("takes the system default when nothing is saved", async () => {
    listInputs(["built-in"]);

    expect(await startWith(null)).toBeNull();
  });
});
