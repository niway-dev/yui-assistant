import type { ReactNode } from "react";
import { fireEvent, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingsProvider } from "@renderer/app/settings-context";
import { installFakeApi } from "@renderer/test/fake-api";
import { DEFAULT_SETTINGS } from "@renderer/test/render";
import { captureEngine } from "./capture-engine";
import { useCapture } from "./use-capture";

// The engine loads the PCM tap worklet by URL; there is no worklet scope
// under jsdom. Nothing here starts capture, but the import still has to
// resolve to a string.
vi.mock("./pcm-tap.worklet?worker&url", () => ({ default: "worklet.js" }));

/** `useCapture` reads the audio mode and display from settings, and nothing else. */
function Providers({ children }: { children: ReactNode }) {
  return <SettingsProvider initialSettings={DEFAULT_SETTINGS}>{children}</SettingsProvider>;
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
