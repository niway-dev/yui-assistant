import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { useTranscriptionState } from "./use-transcription-state";

describe("useTranscriptionState", () => {
  it("seeds from getState and follows broadcasts", async () => {
    const state = installFakeApi({ transcriptionState: { status: "preparing" } });
    const { result } = renderHook(() => useTranscriptionState());

    await waitFor(() => expect(result.current.status).toBe("preparing"));

    act(() =>
      state.emitTranscriptionState({
        ...state.transcriptionState,
        status: "ready",
        queueDepth: 2,
      }),
    );

    expect(result.current).toMatchObject({ status: "ready", queueDepth: 2 });
  });

  /**
   * The seed and the broadcasts race: `getState()` is a round trip, and main
   * can change state (and broadcast it) while its answer is still in flight.
   * That answer is then older news, and applying it would show a state main
   * has already left — with nothing to correct it until the next change.
   */
  it("keeps a broadcast that arrived while getState() was still in flight", async () => {
    const state = installFakeApi({ transcriptionState: { status: "preparing" } });
    const stale = state.transcriptionState;
    let releaseSeed = (): void => {};
    window.api.transcription.getState = () =>
      new Promise((resolve) => {
        releaseSeed = () => resolve(stale);
      });

    const { result } = renderHook(() => useTranscriptionState());

    act(() => state.emitTranscriptionState({ ...stale, status: "ready", queueDepth: 2 }));
    expect(result.current).toMatchObject({ status: "ready", queueDepth: 2 });

    await act(async () => {
      releaseSeed();
      await Promise.resolve();
    });

    expect(result.current).toMatchObject({ status: "ready", queueDepth: 2 });
  });
});
