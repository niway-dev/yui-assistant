import type { CurrentSession } from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CallRecorder, CallRecorderState } from "./call-recorder";
import { createSessionRecorder } from "./session-recorder";

function session(sessionId: string, saveCallAudio: boolean | undefined): CurrentSession {
  return {
    sessionId,
    profileSlug: "p",
    startedAt: 1_000,
    settings: { audioMode: "both", captureDisplayId: null, saveCallAudio },
  } as CurrentSession;
}

function fakeRecorder(sessionId: string, stop: () => Promise<void> = async () => {}) {
  let state: CallRecorderState = "idle";
  const listeners = new Set<() => void>();
  const recorder: CallRecorder = {
    sessionId,
    getState: () => state,
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    start: vi.fn(async () => {
      state = "recording";
      for (const l of listeners) l();
      return true;
    }),
    pause: vi.fn(() => {
      state = "paused";
      for (const l of listeners) l();
    }),
    resume: vi.fn(),
    stop: vi.fn(stop),
  };
  return recorder;
}

beforeEach(() => {
  installFakeApi();
});

describe("session recorder", () => {
  it("creates no recorder when the session does not save call audio", async () => {
    const create = vi.fn();
    const recorder = createSessionRecorder(create);
    await recorder.begin(session("s1", false));
    await recorder.begin(session("s2", undefined));
    expect(create).not.toHaveBeenCalled();
    expect(recorder.indicator()).toBe("off");
  });

  it("records a session that saves audio and shows the indicator while it does", async () => {
    const fake = fakeRecorder("s1");
    const recorder = createSessionRecorder(() => fake);
    await recorder.begin(session("s1", true));
    expect(fake.start).toHaveBeenCalled();
    expect(recorder.indicator()).toBe("recording");
    recorder.pause();
    expect(recorder.indicator()).toBe("paused");
    await recorder.end();
    expect(fake.stop).toHaveBeenCalled();
    expect(recorder.indicator()).toBe("off");
  });

  it("does not start a second recorder when capture resumes in the same session", async () => {
    const create = vi.fn(() => fakeRecorder("s1"));
    const recorder = createSessionRecorder(create);
    await recorder.begin(session("s1", true));
    await recorder.begin(session("s1", true));
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("records a resumed call's next part on the part's own clock, into its own part (ADR-0083)", async () => {
    const created: unknown[] = [];
    const recorder = createSessionRecorder((options) => {
      created.push(options);
      return fakeRecorder("s1");
    });
    await recorder.begin(session("s1", true));
    await recorder.end();
    await recorder.begin({ ...session("s1", true), partIndex: 1, partStartedAt: 90_000 });

    expect(created).toEqual([
      { sessionId: "s1", startedAt: 1_000, audioMode: "both" },
      { sessionId: "s1", startedAt: 90_000, audioMode: "both", partIndex: 1 },
    ]);
  });

  it("does not reuse part 1's recorder for part 2 of the same call", async () => {
    const create = vi.fn(() => fakeRecorder("s1"));
    const recorder = createSessionRecorder(create);
    await recorder.begin(session("s1", true));
    await recorder.begin({ ...session("s1", true), partIndex: 1, partStartedAt: 90_000 });
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("lets End close the session even when the recording never finishes", async () => {
    vi.useFakeTimers();
    try {
      const fake = fakeRecorder("s1", () => new Promise(() => {}));
      const recorder = createSessionRecorder(() => fake, 100);
      await recorder.begin(session("s1", true));
      const ended = recorder.end();
      await vi.advanceTimersByTimeAsync(100);
      await expect(ended).resolves.toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});
