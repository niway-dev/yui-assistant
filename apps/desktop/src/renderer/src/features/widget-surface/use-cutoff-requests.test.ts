import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { captureEngine } from "@renderer/features/capture/capture-engine";
import { installFakeApi } from "@renderer/test/fake-api";
import { useCutoffRequests } from "./use-cutoff-requests";

const CUTOFF = { atEpochMs: 5, lastFrameIndexByChannel: { mic: 9, system: -1 } };

/** Puts the engine singleton into the state this window would be in mid-run, without opening a device. */
function engineIsRunning(running: boolean): void {
  vi.spyOn(captureEngine, "getSnapshot").mockReturnValue({
    ...captureEngine.getSnapshot(),
    isRunning: running,
  });
}

/**
 * The capture owner's half of the brokered Ask cutoff (spec §7). Every request
 * this window receives gets an answer while it is mounted — a real cutoff when
 * it holds a run, and `null` when it does not, which is an answer and not a
 * silence.
 */
describe("useCutoffRequests", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("answers with the cutoff its own engine freezes while a run is live", async () => {
    const state = installFakeApi();
    engineIsRunning(true);
    const markCutoff = vi.spyOn(captureEngine, "markCutoff").mockReturnValue(CUTOFF);
    renderHook(() => useCutoffRequests());

    act(() => state.emitCutoffRequest({ requestId: "c1" }));

    await waitFor(() => expect(state.cutoffReplies).toHaveLength(1));
    expect(state.cutoffReplies[0]).toEqual({ requestId: "c1", cutoff: CUTOFF });
    expect(markCutoff).toHaveBeenCalledTimes(1);
  });

  /**
   * Pause is a control a person uses mid-call, and asking straight after it is
   * ordinary. Answering `null` at once is what keeps that Ask off main's
   * deadline — staying silent would produce the same value half a second later
   * and stall the answer for no reason.
   */
  it("answers null, rather than staying silent, while it is mounted but not capturing", async () => {
    const state = installFakeApi();
    engineIsRunning(false);
    const markCutoff = vi.spyOn(captureEngine, "markCutoff");
    renderHook(() => useCutoffRequests());

    act(() => state.emitCutoffRequest({ requestId: "c1" }));

    await waitFor(() => expect(state.cutoffReplies).toHaveLength(1));
    expect(state.cutoffReplies[0]).toEqual({ requestId: "c1", cutoff: null });
    // Never a cutoff off idle rigs: `markCutoff()` with no run names frame -1
    // on every channel and would read downstream like a real freeze.
    expect(markCutoff).not.toHaveBeenCalled();
  });

  it("answers every request with its own id, so two Asks never cross", async () => {
    const state = installFakeApi();
    engineIsRunning(true);
    vi.spyOn(captureEngine, "markCutoff").mockReturnValue(CUTOFF);
    renderHook(() => useCutoffRequests());

    act(() => {
      state.emitCutoffRequest({ requestId: "c1" });
      state.emitCutoffRequest({ requestId: "c2" });
    });

    await waitFor(() => expect(state.cutoffReplies).toHaveLength(2));
    expect(state.cutoffReplies.map((reply) => reply.requestId)).toEqual(["c1", "c2"]);
  });

  it("stops answering once unmounted, leaving main's deadline to cover a window that is gone", async () => {
    const state = installFakeApi();
    engineIsRunning(true);
    const { unmount } = renderHook(() => useCutoffRequests());

    unmount();
    act(() => state.emitCutoffRequest({ requestId: "c1" }));

    await waitFor(() => expect(state.cutoffReplies).toEqual([]));
  });

  it("survives a reply that rejects instead of taking the window down with it", async () => {
    const state = installFakeApi();
    engineIsRunning(false);
    vi.spyOn(window.api.ask, "provideCutoff").mockRejectedValue(new Error("channel is gone"));
    renderHook(() => useCutoffRequests());

    act(() => state.emitCutoffRequest({ requestId: "c1" }));

    await waitFor(() => expect(state.cutoffReplies).toEqual([]));
  });
});
