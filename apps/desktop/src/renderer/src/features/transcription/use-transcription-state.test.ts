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
});
