import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { SessionProvider, useSession } from "./session-context";

describe("useSession", () => {
  it("seeds from window.api.session.getCurrent() on mount", async () => {
    installFakeApi({ currentSession: { sessionId: "s1", profileSlug: "interview" } });
    const { result } = renderHook(() => useSession(), { wrapper: SessionProvider });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.currentSession).toEqual({
      sessionId: "s1",
      profileSlug: "interview",
      startedAt: 1_700_000_000_000,
      settings: {
        audioMode: "both",
        captureDisplayId: null,
        transcriptionMode: "local-parakeet",
        answers: {
          version: 1,
          tier: "BYOK",
          vendor: "GEMINI",
          modelId: "gemini-3.8-flash",
          localModelId: "qwen3.5-4b-instruct",
        },
      },
    });
  });

  it("start() calls window.api.session.start and updates currentSession", async () => {
    const state = installFakeApi();
    const { result } = renderHook(() => useSession(), { wrapper: SessionProvider });
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.start("interview");
    });

    expect(state.sessionStartCalls).toEqual(["interview"]);
    expect(result.current.currentSession?.profileSlug).toBe("interview");
  });

  it("close() calls window.api.session.close and clears currentSession", async () => {
    const state = installFakeApi({ currentSession: { sessionId: "s1", profileSlug: "interview" } });
    const { result } = renderHook(() => useSession(), { wrapper: SessionProvider });
    await waitFor(() => expect(result.current.currentSession).not.toBeNull());

    await act(async () => {
      await result.current.close();
    });

    expect(state.sessionCloseCalls).toBe(1);
    expect(result.current.currentSession).toBeNull();
  });

  it("follows session:changed broadcasts from main without a remount", async () => {
    const state = installFakeApi();
    const { result } = renderHook(() => useSession(), { wrapper: SessionProvider });
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() =>
      state.emitSessionChanged({
        sessionId: "s2",
        profileSlug: "p",
        startedAt: 1,
        settings: state.defaultSessionSettings,
      }),
    );
    expect(result.current.currentSession?.sessionId).toBe("s2");

    act(() => state.emitSessionChanged(null));
    expect(result.current.currentSession).toBeNull();
  });

  it("start passes the session settings through", async () => {
    const state = installFakeApi();
    const { result } = renderHook(() => useSession(), { wrapper: SessionProvider });
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(() =>
      result.current.start("p", { ...state.defaultSessionSettings, audioMode: "system" }),
    );

    expect(state.sessionStarts.at(-1)).toMatchObject({
      profileSlug: "p",
      settings: { audioMode: "system" },
    });
  });

  it("tracks digest-started then digest-finished as lastDigestStatus", async () => {
    const state = installFakeApi();
    const { result } = renderHook(() => useSession(), { wrapper: SessionProvider });
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => state.emitDigestStarted("s1"));
    expect(result.current.lastDigestStatus).toEqual({ sessionId: "s1", state: "started" });

    act(() =>
      state.emitDigestFinished({ sessionId: "s1", outcome: { kind: "complete", summary: "x" } }),
    );
    expect(result.current.lastDigestStatus).toEqual({
      sessionId: "s1",
      state: "complete",
      detail: { kind: "complete", summary: "x" },
    });
  });
});
