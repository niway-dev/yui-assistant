import { createElement, type ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nRoot } from "@renderer/app/i18n-root";
import { hydrateSettings } from "@renderer/app/settings-store";
import { captureEngine } from "@renderer/features/capture/capture-engine";
import { installFakeApi } from "@renderer/test/fake-api";
import { DEFAULT_SETTINGS } from "@renderer/test/render";
import { useAsk } from "./use-ask";

/** `useAsk` reads translations, so every `renderHook` in this file needs an i18n context — the same one `main.tsx` mounts, minus the providers this hook never touches. */
hydrateSettings(DEFAULT_SETTINGS);

function wrapper({ children }: { children: ReactNode }) {
  return createElement(I18nRoot, { children });
}

describe("useAsk", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("starts idle and moves to streaming as soon as ask() is called", async () => {
    installFakeApi({ askEvents: [] });
    const { result } = renderHook(() => useAsk(), { wrapper });

    expect(result.current.state.status).toBe("idle");

    act(() =>
      result.current.ask({ profileSlug: "interview", question: "What is my salary figure?" }),
    );

    expect(result.current.state.status).toBe("streaming");
    expect(result.current.state.text).toBe("");
  });

  it("accumulates text-delta events and resolves to the final text on done", async () => {
    installFakeApi({
      askEvents: [
        { type: "text-delta", text: "The " },
        { type: "text-delta", text: "answer is 42." },
        {
          type: "done",
          model: "gemini-2.5-flash",
          text: "The answer is 42.",
          finishReason: "stop",
        },
      ],
    });
    const { result } = renderHook(() => useAsk(), { wrapper });

    act(() => result.current.ask({ profileSlug: "interview", question: "What is the answer?" }));

    await waitFor(() => expect(result.current.state.status).toBe("done"));
    expect(result.current.state.text).toBe("The answer is 42.");
  });

  it("surfaces a refused event with its reason, without ever reaching 'done'", async () => {
    installFakeApi({
      askEvents: [{ type: "refused", reason: "This profile is marked confidential..." }],
    });
    const { result } = renderHook(() => useAsk(), { wrapper });

    act(() =>
      result.current.ask({ profileSlug: "confidential-meeting", question: "What did we agree?" }),
    );

    await waitFor(() => expect(result.current.state.status).toBe("refused"));
    expect(result.current.state.message).toContain("confidential");
  });

  it("keeps the free-sessions refusal code alongside the reason", async () => {
    installFakeApi({
      askEvents: [
        {
          type: "refused",
          reason: "Sign in to get 5 more free sessions.",
          code: "sign-in-required",
        },
      ],
    });
    const { result } = renderHook(() => useAsk(), { wrapper });

    act(() => result.current.ask({ profileSlug: "interview", question: "?" }));

    await waitFor(() => expect(result.current.state.status).toBe("refused"));
    expect(result.current.state.code).toBe("sign-in-required");
  });

  it("surfaces an error event with its message", async () => {
    installFakeApi({ askEvents: [{ type: "error", message: "provider unavailable" }] });
    const { result } = renderHook(() => useAsk(), { wrapper });

    act(() => result.current.ask({ profileSlug: "interview", question: "?" }));

    await waitFor(() => expect(result.current.state.status).toBe("error"));
    expect(result.current.state.message).toBe("provider unavailable");
  });

  /**
   * `ask:ask` can reject outright — a malformed request, or main throwing
   * before it ever streams. Without a rejection handler the hook stays on
   * `streaming` for good and the panel reads "Asking…" forever, which is
   * exactly what Phase 11's manual session hit.
   */
  it("ends in error when the ask:ask invoke itself rejects, instead of hanging on 'streaming'", async () => {
    installFakeApi({ askEvents: [] });
    vi.spyOn(window.api.ask, "ask").mockRejectedValue(new Error("ask:ask expects a valid request"));
    const { result } = renderHook(() => useAsk(), { wrapper });

    act(() => result.current.ask({ profileSlug: "interview", question: "?" }));

    await waitFor(() => expect(result.current.state.status).toBe("error"));
    // Only a product sentence reaches the UI, never the raw IPC text (spec I6).
    expect(result.current.state.message).toBe(
      "The question could not be sent. Try again in a moment.",
    );
  });

  it("records tool-call events so the UI can show a 'searching notes' notice", async () => {
    installFakeApi({
      askEvents: [
        {
          type: "tool-call",
          toolCallId: "abc",
          toolName: "searchProfileNotes",
          input: { query: "salary" },
        },
        {
          type: "tool-result",
          toolCallId: "abc",
          toolName: "searchProfileNotes",
          output: { matches: [] },
        },
        { type: "done", model: "gemini-2.5-flash", text: "answer", finishReason: "stop" },
      ],
    });
    const { result } = renderHook(() => useAsk(), { wrapper });

    act(() => result.current.ask({ profileSlug: "interview", question: "?" }));

    await waitFor(() => expect(result.current.state.status).toBe("done"));
    expect(result.current.state.toolCalls).toEqual([
      { toolCallId: "abc", toolName: "searchProfileNotes" },
    ]);
  });

  it("ignores a chunk tagged with a different (stale) askId", async () => {
    const state = installFakeApi({ askEvents: [] });
    const { result } = renderHook(() => useAsk(), { wrapper });

    act(() => result.current.ask({ profileSlug: "interview", question: "first question" }));
    await waitFor(() => expect(result.current.state.status).toBe("streaming"));

    act(() =>
      state.emitAskChunk("some-other-stale-ask-id", {
        type: "text-delta",
        text: "should not apply",
      }),
    );

    expect(result.current.state.text).toBe("");
  });

  it("a fresh ask() resets state even if a previous run had errored", async () => {
    installFakeApi({ askEvents: [{ type: "error", message: "first failure" }] });
    const { result } = renderHook(() => useAsk(), { wrapper });

    act(() => result.current.ask({ profileSlug: "interview", question: "first" }));
    await waitFor(() => expect(result.current.state.status).toBe("error"));

    act(() => result.current.ask({ profileSlug: "interview", question: "second" }));
    expect(result.current.state.status).toBe("streaming");
    expect(result.current.state.message).toBeNull();
  });

  /**
   * This hook runs in the panel window, which owns no capture rigs at all —
   * so the cutoff it sends can only be the one main brokered from the window
   * that does. Freezing it locally is exactly the bug this replaced: the
   * engine here is never running, so it always froze nothing.
   */
  it("sends the cutoff main brokered from the capture owner with the request", async () => {
    const state = installFakeApi({
      captureCutoff: { atEpochMs: 5, lastFrameIndexByChannel: { mic: 3, system: -1 } },
    });
    const { result } = renderHook(() => useAsk(), { wrapper });

    act(() => result.current.ask({ profileSlug: "interview", question: "q" }));

    await waitFor(() =>
      expect(state.askCalls[0]?.captureCutoff).toEqual({
        atEpochMs: 5,
        lastFrameIndexByChannel: { mic: 3, system: -1 },
      }),
    );
  });

  it("sends a null capture cutoff when main has no capture owner to freeze one", async () => {
    const state = installFakeApi({ captureCutoff: null });
    const markCutoff = vi.spyOn(captureEngine, "markCutoff");
    const { result } = renderHook(() => useAsk(), { wrapper });

    act(() => result.current.ask({ profileSlug: "interview", question: "q" }));

    await waitFor(() => expect(state.askCalls).toHaveLength(1));
    expect(state.askCalls[0]?.captureCutoff).toBeNull();
    // Never from this window's own engine, running or not: only the capture
    // owner may freeze a cutoff, and this window is not it.
    expect(markCutoff).not.toHaveBeenCalled();
  });

  it("asks main for the cutoff before the request, so the freeze is at activation", async () => {
    const state = installFakeApi({ currentSession: { sessionId: "s1", profileSlug: "interview" } });
    const order: string[] = [];
    vi.spyOn(window.api.ask, "requestCaptureCutoff").mockImplementation(async () => {
      order.push("cutoff");
      return { atEpochMs: 5, lastFrameIndexByChannel: { mic: 3, system: -1 } };
    });
    const realAsk = window.api.ask.ask.bind(window.api.ask);
    vi.spyOn(window.api.ask, "ask").mockImplementation(async (request) => {
      order.push("ask");
      return realAsk(request);
    });
    const { result } = renderHook(() => useAsk(), { wrapper });

    act(() => result.current.ask({ profileSlug: "interview", question: "q" }));

    await waitFor(() => expect(state.askCalls).toHaveLength(1));
    expect(order).toEqual(["cutoff", "ask"]);
  });

  it("ends in error, rather than hanging on 'streaming', when the cutoff broker itself rejects", async () => {
    installFakeApi();
    vi.spyOn(window.api.ask, "requestCaptureCutoff").mockRejectedValue(
      new Error("ask:request-cutoff is not registered"),
    );
    const { result } = renderHook(() => useAsk(), { wrapper });

    act(() => result.current.ask({ profileSlug: "interview", question: "q" }));

    await waitFor(() => expect(result.current.state.status).toBe("error"));
    expect(result.current.state.message).toBe(
      "The question could not be sent. Try again in a moment.",
    );
  });

  /**
   * The `askAboutTheCall` shortcut sends `question: null` (main substitutes
   * its own instruction — `ask-session.ts`), never an empty string standing
   * in for "nothing typed." `ask()` must carry that straight through and
   * start streaming exactly as it would for any typed question, rather than
   * treating `null` as a reason to refuse.
   */
  it("submits a null question with the brokered cutoff, and does not refuse the way an empty string does", async () => {
    const state = installFakeApi({
      captureCutoff: { atEpochMs: 5, lastFrameIndexByChannel: { mic: 3, system: -1 } },
      askEvents: [],
    });
    const { result } = renderHook(() => useAsk(), { wrapper });

    act(() => result.current.ask({ profileSlug: "interview", question: null }));

    expect(result.current.state.status).toBe("streaming");
    await waitFor(() => expect(state.askCalls).toHaveLength(1));
    expect(state.askCalls[0]?.question).toBeNull();
    expect(state.askCalls[0]?.captureCutoff).toEqual({
      atEpochMs: 5,
      lastFrameIndexByChannel: { mic: 3, system: -1 },
    });
  });

  it("enters context-incomplete on that event and resolvePending forwards the decision for the active ask", async () => {
    const state = installFakeApi({
      askEvents: [{ type: "context-incomplete", pendingSegments: 2, reason: "2 pending" }],
    });
    const { result } = renderHook(() => useAsk(), { wrapper });

    act(() => result.current.ask({ profileSlug: "interview", question: "q" }));

    await waitFor(() =>
      expect(result.current.state).toMatchObject({
        status: "context-incomplete",
        pendingSegments: 2,
      }),
    );

    act(() => result.current.resolvePending("proceed"));

    await waitFor(() =>
      expect(state.resolvePendingCalls).toEqual([{ askId: "fake-ask-1", decision: "proceed" }]),
    );
    expect(result.current.state.status).toBe("streaming");
  });

  /**
   * The Cancel button appears the instant `ask()` sets `streaming`,
   * synchronously — well before `ask:ask`'s own IPC round trip (and any
   * capture-cutoff wait ahead of it) resolves and records an `askId`. A
   * click landing in that window used to hit `cancel()`'s "no active id,
   * do nothing" branch and vanish silently. It must instead be honoured the
   * moment the id arrives.
   */
  it("honours a cancel clicked before ask:ask's own round trip has resolved an askId", async () => {
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [],
    });
    const { result } = renderHook(() => useAsk(), { wrapper });

    act(() => {
      result.current.ask({ profileSlug: "interview", question: "q" });
      // Synchronously, before the fake's own `ask.ask()` promise (and the
      // cutoff wait ahead of it) has had a chance to resolve.
      result.current.cancel();
    });

    expect(result.current.state.status).toBe("cancelled");

    await waitFor(() => expect(state.cancelCalls).toHaveLength(1));
    expect(state.cancelCalls[0]).toBe("fake-ask-1");
    // The state stays cancelled — a `cancelled` broadcast that might still
    // arrive for this askId is filtered out since it is no longer active.
    expect(result.current.state.status).toBe("cancelled");
  });

  it("requests a cutoff for assist-me and context asks, but not for general or analyze-screen", async () => {
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "p" },
      askEvents: [],
    });
    const { result } = renderHook(() => useAsk(), { wrapper });
    act(() => result.current.ask({ profileSlug: "p", action: "assist-me", question: null }));
    await waitFor(() => expect(state.askCalls).toHaveLength(1));
    expect(state.askCalls[0]!.captureCutoff).not.toBeNull();

    act(() =>
      result.current.ask({
        profileSlug: "p",
        action: "analyze-screen",
        question: null,
        imageRef: "screenshots/a.png",
      }),
    );
    await waitFor(() => expect(state.askCalls).toHaveLength(2));
    expect(state.askCalls[1]!.captureCutoff).toBeNull();
  });

  /**
   * Spec §5.5: main dying (or the session closing) mid-stream must not leave
   * the composer stuck on `streaming` forever — the only way out today would
   * be a Cancel button firing an IPC into a process that no longer has this
   * ask running.
   */
  it("moves out of streaming into an error state when the current session disappears mid-stream", async () => {
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [],
    });
    const { result } = renderHook(() => useAsk(), { wrapper });

    act(() => result.current.ask({ profileSlug: "interview", question: "q" }));
    await waitFor(() => expect(result.current.state.status).toBe("streaming"));

    act(() => state.emitSessionChanged(null));

    expect(result.current.state.status).toBe("error");
    expect(result.current.state.message).toBeTruthy();
  });

  it("does nothing when the session changes while no ask is streaming", async () => {
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
    });
    const { result } = renderHook(() => useAsk(), { wrapper });

    act(() => state.emitSessionChanged(null));

    expect(result.current.state.status).toBe("idle");
  });

  /** A deferred `ask:ask` response, so a test decides when each run's id arrives. */
  function deferredAskIds() {
    const resolvers: Array<(value: { askId: string }) => void> = [];
    vi.spyOn(window.api.ask, "ask").mockImplementation(
      () =>
        new Promise<{ askId: string }>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    return {
      resolve: (index: number, askId: string) => resolvers[index]?.({ askId }),
      count: () => resolvers.length,
    };
  }

  /**
   * Spec F15: Cancel before run #1's id arrived, then an immediate re-ask,
   * used to reset the pending cancel; run #1's id then became the active one
   * and streamed into Ask #2's state. Run #1 is superseded: it is cancelled
   * in main and its events never reach state.
   */
  it("cancels a superseded run once its id arrives and never applies its events", async () => {
    const state = installFakeApi({ askEvents: [] });
    const askIds = deferredAskIds();
    const { result } = renderHook(() => useAsk(), { wrapper });

    act(() => {
      result.current.ask({ profileSlug: "interview", question: "first" });
      result.current.cancel();
    });
    act(() => result.current.ask({ profileSlug: "interview", question: "second" }));
    await waitFor(() => expect(askIds.count()).toBe(2));

    await act(async () => askIds.resolve(0, "run-1"));
    await waitFor(() => expect(state.cancelCalls).toEqual(["run-1"]));
    act(() => state.emitAskChunk("run-1", { type: "text-delta", text: "stale text" }));

    expect(result.current.state.text).toBe("");
    expect(result.current.state.askId).toBeNull();
    expect(result.current.state.status).toBe("streaming");

    await act(async () => askIds.resolve(1, "run-2"));
    await waitFor(() => expect(result.current.state.askId).toBe("run-2"));
    act(() => state.emitAskChunk("run-2", { type: "text-delta", text: "fresh" }));

    expect(result.current.state.text).toBe("fresh");
    expect(state.cancelCalls).toEqual(["run-1"]);
  });

  it("cancels a run superseded by a re-ask even without a Cancel click", async () => {
    const state = installFakeApi({ askEvents: [] });
    const askIds = deferredAskIds();
    const { result } = renderHook(() => useAsk(), { wrapper });

    act(() => result.current.ask({ profileSlug: "interview", question: "first" }));
    act(() => result.current.ask({ profileSlug: "interview", question: "second" }));
    await waitFor(() => expect(askIds.count()).toBe(2));
    await act(async () => askIds.resolve(1, "run-2"));
    await act(async () => askIds.resolve(0, "run-1"));

    await waitFor(() => expect(state.cancelCalls).toEqual(["run-1"]));
    expect(result.current.state.askId).toBe("run-2");
  });

  /** Spec I2: nothing after the terminal — a second terminal cannot flip a finished run. */
  it("ignores every event for an askId after its first terminal", async () => {
    const state = installFakeApi({ askEvents: [] });
    const { result } = renderHook(() => useAsk(), { wrapper });

    act(() => result.current.ask({ profileSlug: "interview", question: "q" }));
    await waitFor(() => expect(result.current.state.askId).toBe("fake-ask-1"));

    act(() => {
      state.emitAskChunk("fake-ask-1", { type: "text-delta", text: "Answer." });
      state.emitAskChunk("fake-ask-1", {
        type: "done",
        model: "gemini-2.5-flash",
        text: "Answer.",
        finishReason: "stop",
      });
      state.emitAskChunk("fake-ask-1", { type: "error", message: "late" });
      state.emitAskChunk("fake-ask-1", { type: "text-delta", text: " more" });
    });

    expect(result.current.state).toMatchObject({
      status: "done",
      text: "Answer.",
      message: null,
    });
  });
});
