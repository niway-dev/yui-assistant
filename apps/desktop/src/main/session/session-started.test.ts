import { describe, expect, it } from "vitest";
import { handleSessionStarted, type SessionStartedDeps } from "./session-started";

function baseDeps(overrides?: Partial<SessionStartedDeps>): SessionStartedDeps & {
  calls: string[];
} {
  const calls: string[] = [];
  return {
    calls,
    notifyConfidentialTracker: (profileSlug) => {
      calls.push(`tracker:${profileSlug}`);
    },
    getProfileSlug: () => "profile-a",
    startTranscription: (sessionId) => {
      calls.push(`transcription:${sessionId}`);
    },
    notifyRouter: () => {
      calls.push("router");
    },
    ...overrides,
  };
}

describe("handleSessionStarted", () => {
  it("notifies the confidential tracker before starting transcription or the router", () => {
    const deps = baseDeps();
    handleSessionStarted(deps, "session-1");
    expect(deps.calls).toEqual(["tracker:profile-a", "transcription:session-1", "router"]);
  });

  it("has already notified the tracker by the time startTranscription throws", () => {
    const deps = baseDeps({
      startTranscription: () => {
        throw new Error("transcription boom");
      },
    });
    expect(() => handleSessionStarted(deps, "session-1")).toThrow("transcription boom");
    expect(deps.calls).toEqual(["tracker:profile-a"]);
  });

  it("has already notified the tracker by the time notifyRouter throws", () => {
    const deps = baseDeps({
      notifyRouter: () => {
        throw new Error("router boom");
      },
    });
    expect(() => handleSessionStarted(deps, "session-1")).toThrow("router boom");
    expect(deps.calls).toEqual(["tracker:profile-a", "transcription:session-1"]);
  });
});
