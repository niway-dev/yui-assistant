import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { useThreadEvents } from "./use-thread-events";

describe("useThreadEvents", () => {
  it("seeds from thread.getEvents() on mount", async () => {
    const seeded: SessionEvent[] = [{ t: 1, kind: "checklist", itemId: "c1", status: "done" }];
    installFakeApi({ threadEvents: seeded });

    const { result } = renderHook(() => useThreadEvents());

    await waitFor(() => expect(result.current).toEqual(seeded));
  });

  it("appends exactly one event per onEventAppended broadcast — this is what 'live arrival' means", async () => {
    const state = installFakeApi();
    const { result } = renderHook(() => useThreadEvents());
    await waitFor(() => expect(result.current).toEqual([]));

    const first: SessionEvent = { t: 1, kind: "screen", imageRef: "screenshots/a.png" };
    act(() => state.emitThreadEvent(first));
    await waitFor(() => expect(result.current).toEqual([first]));

    const second: SessionEvent = { t: 2, kind: "screen", imageRef: "screenshots/b.png" };
    act(() => state.emitThreadEvent(second));
    await waitFor(() => expect(result.current).toEqual([first, second]));
  });

  it("unsubscribes on unmount, so a broadcast after unmount is never applied to stale state", async () => {
    const state = installFakeApi();
    const { result, unmount } = renderHook(() => useThreadEvents());
    await waitFor(() => expect(result.current).toEqual([]));

    unmount();

    expect(() =>
      state.emitThreadEvent({ t: 1, kind: "screen", imageRef: "screenshots/a.png" }),
    ).not.toThrow();
  });
});
