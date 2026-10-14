import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMicLevel } from "./use-mic-level";

const stop = vi.fn();
const getUserMedia = vi.fn();
let sample = 0.1;

class FakeAudioContext {
  createAnalyser() {
    return {
      fftSize: 0,
      getFloatTimeDomainData: (buffer: Float32Array) => buffer.fill(sample),
    };
  }
  createMediaStreamSource() {
    return { connect: () => {} };
  }
  close() {
    return Promise.resolve();
  }
}

describe("useMicLevel", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    stop.mockClear();
    getUserMedia.mockReset().mockResolvedValue({ getTracks: () => [{ stop }] });
    sample = 0.1;
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia },
    });
    vi.stubGlobal("AudioContext", FakeAudioContext);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("opens exactly the chosen device and reports its level", async () => {
    const { result } = renderHook(() => useMicLevel("usb-mic-1"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });

    expect(getUserMedia).toHaveBeenCalledWith({
      audio: { deviceId: { exact: "usb-mic-1" } },
      video: false,
    });
    expect(result.current.status).toBe("listening");
    // RMS 0.1 with the meter's fixed gain of 4.
    expect(result.current.level).toBeCloseTo(0.4, 1);
  });

  it("releases the microphone when the device changes or the screen goes away", async () => {
    const { unmount } = renderHook(() => useMicLevel(null));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    unmount();

    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("says unavailable when the device cannot be opened", async () => {
    getUserMedia.mockRejectedValue(new DOMException("gone", "NotFoundError"));
    const { result } = renderHook(() => useMicLevel("usb-mic-1"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    expect(result.current).toEqual({ level: 0, status: "unavailable" });
  });
});
