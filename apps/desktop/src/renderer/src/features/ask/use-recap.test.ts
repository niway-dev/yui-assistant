import { createElement, type ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nRoot } from "@renderer/app/i18n-root";
import { hydrateSettings } from "@renderer/app/settings-store";
import { installFakeApi } from "@renderer/test/fake-api";
import { DEFAULT_SETTINGS } from "@renderer/test/render";
import { useRecap } from "./use-recap";

hydrateSettings(DEFAULT_SETTINGS);

function wrapper({ children }: { children: ReactNode }) {
  return createElement(I18nRoot, { children });
}

describe("useRecap", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("generate() requests a capture cutoff and calls recap.generate with it", async () => {
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      recapEvents: [],
    });
    const { result } = renderHook(() => useRecap(), { wrapper });

    act(() => result.current.generate());

    await waitFor(() => expect(state.recapCalls).toHaveLength(1));
    expect(state.recapCalls[0]).toEqual({ captureCutoff: expect.anything() });
  });

  it("updates chunk/chunks on a progress event", async () => {
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      recapEvents: [
        { type: "progress", chunk: 1, chunks: 2 },
        { type: "progress", chunk: 2, chunks: 2 },
      ],
    });
    const { result } = renderHook(() => useRecap(), { wrapper });

    act(() => result.current.generate());

    await waitFor(() => {
      expect(result.current.state.chunk).toBe(2);
      expect(result.current.state.chunks).toBe(2);
    });
    expect(result.current.state.status).toBe("running");
  });

  it("sets the message on a failed event", async () => {
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      recapEvents: [{ type: "failed", message: "Nothing to recap yet." }],
    });
    const { result } = renderHook(() => useRecap(), { wrapper });

    act(() => result.current.generate());

    await waitFor(() => expect(result.current.state.status).toBe("failed"));
    expect(result.current.state.message).toBe("Nothing to recap yet.");
  });

  it("moves to a distinct cancelled state on a cancelled event, rather than back to idle silently", async () => {
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      recapEvents: [{ type: "cancelled" }],
    });
    const { result } = renderHook(() => useRecap(), { wrapper });

    act(() => result.current.generate());

    await waitFor(() => expect(result.current.state.status).toBe("cancelled"));
    expect(result.current.state.status).not.toBe("idle");
  });

  it("does not overwrite the owning run's state when the resolved generate() call reports alreadyRunning (item 1, 2026-09-11 fix wave)", async () => {
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      recapEvents: [
        { type: "context-incomplete", pendingSegments: 1, reason: "still transcribing" },
      ],
      recapAlreadyRunning: true,
    });
    const { result } = renderHook(() => useRecap(), { wrapper });

    act(() => result.current.generate());

    // The owning run's own broadcast (`context-incomplete`) must be what the
    // hook ends up showing — not a bare "running" written by this second
    // call's resolved `alreadyRunning` branch, which would otherwise
    // silently destroy the pending prompt the owning run is showing.
    await waitFor(() => expect(result.current.state.status).toBe("context-incomplete"));
    expect(state.recapCalls).toHaveLength(1);
  });

  it("moves to refused with its code on a refused event, never staying on running", async () => {
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      recapEvents: [{ type: "refused", code: "sign-in-required" }],
    });
    const { result } = renderHook(() => useRecap(), { wrapper });

    act(() => result.current.generate());

    await waitFor(() => expect(result.current.state.status).toBe("refused"));
    expect(result.current.state.code).toBe("sign-in-required");
    expect(result.current.state.status).not.toBe("running");
  });

  it("moves to done on a done event", async () => {
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      recapEvents: [{ type: "done" }],
    });
    const { result } = renderHook(() => useRecap(), { wrapper });

    act(() => result.current.generate());

    await waitFor(() => expect(result.current.state.status).toBe("done"));
  });
});
