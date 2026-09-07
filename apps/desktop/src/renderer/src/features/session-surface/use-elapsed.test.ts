import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useElapsed } from "./use-elapsed";

/** An arbitrary fixed wall-clock instant — every assertion below is relative to it. */
const START = 1_700_000_000_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useElapsed", () => {
  it("reads 00:00 for a session that started this instant", () => {
    const { result } = renderHook(() => useElapsed(START, false));

    expect(result.current).toBe("00:00");
  });

  it("reads 00:00 when no session has started", () => {
    const { result } = renderHook(() => useElapsed(null, false));

    act(() => {
      vi.advanceTimersByTime(65_000);
    });

    expect(result.current).toBe("00:00");
  });

  it("reads 01:05 after 65 seconds", () => {
    const { result } = renderHook(() => useElapsed(START, false));

    act(() => {
      vi.advanceTimersByTime(65_000);
    });

    expect(result.current).toBe("01:05");
  });

  it("rolls hours into minutes rather than showing an hours field", () => {
    const { result } = renderHook(() => useElapsed(START, false));

    act(() => {
      vi.advanceTimersByTime(3_661_000);
    });

    expect(result.current).toBe("61:01");
  });

  it("stops advancing while paused, then resumes without jumping", () => {
    const { result, rerender } = renderHook(({ paused }) => useElapsed(START, paused), {
      initialProps: { paused: false },
    });

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(result.current).toBe("00:10");

    rerender({ paused: true });
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(result.current).toBe("00:10");

    // Resuming must continue from the frozen reading, not from the wall clock:
    // the 30 s spent paused are 30 s the session was not being captured.
    rerender({ paused: false });
    expect(result.current).toBe("00:10");

    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(result.current).toBe("00:15");
  });

  it("restarts the clock when a different session becomes current", () => {
    const { result, rerender } = renderHook(({ startedAt }) => useElapsed(startedAt, false), {
      initialProps: { startedAt: START },
    });

    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(result.current).toBe("00:30");

    rerender({ startedAt: START + 30_000 });
    expect(result.current).toBe("00:00");
  });
});
