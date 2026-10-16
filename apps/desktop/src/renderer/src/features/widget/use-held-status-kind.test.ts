import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionStatusKind } from "./session-status";
import { STATUS_HOLD_MS, useHeldStatusKind } from "./use-held-status-kind";

describe("useHeldStatusKind", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const render = (initial: SessionStatusKind) =>
    renderHook(({ live }) => useHeldStatusKind(live), { initialProps: { live: initial } });

  it("keeps a half-second transcription on screen for the whole hold, not a blink", () => {
    const { result, rerender } = render("listening");
    rerender({ live: "transcribing" });
    expect(result.current).toBe("transcribing");

    act(() => vi.advanceTimersByTime(500));
    rerender({ live: "listening" });
    expect(result.current).toBe("transcribing");

    act(() => vi.advanceTimersByTime(STATUS_HOLD_MS - 500 - 1));
    expect(result.current).toBe("transcribing");
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe("listening");
  });

  it("goes calm at once when the work already lasted longer than the hold", () => {
    const { result, rerender } = render("transcribing");
    act(() => vi.advanceTimersByTime(STATUS_HOLD_MS + 100));
    rerender({ live: "listening" });
    expect(result.current).toBe("listening");
  });

  it("never holds back a failure or a pause", () => {
    const { result, rerender } = render("transcribing");
    rerender({ live: "failed" });
    expect(result.current).toBe("failed");

    rerender({ live: "transcribing" });
    rerender({ live: "paused" });
    expect(result.current).toBe("paused");
  });

  it("restarts the hold when work resumes before it ends", () => {
    const { result, rerender } = render("transcribing");
    act(() => vi.advanceTimersByTime(300));
    rerender({ live: "listening" });
    rerender({ live: "transcribing" });
    act(() => vi.advanceTimersByTime(STATUS_HOLD_MS));
    expect(result.current).toBe("transcribing");
  });
});
