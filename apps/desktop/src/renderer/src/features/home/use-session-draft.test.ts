import { createElement, type ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SettingsProvider } from "@renderer/app/settings-context";
import { installFakeApi } from "@renderer/test/fake-api";
import { DEFAULT_SETTINGS } from "@renderer/test/render";
import { useSessionDraft } from "./use-session-draft";

/** `renderHook`'s `wrapper` is called with only `{ children }` — `SettingsProvider` also needs
 * `initialSettings`, so this closes over `DEFAULT_SETTINGS` (the same seed `renderWithProviders`
 * uses) rather than passing it directly. */
function wrapper({ children }: { children: ReactNode }) {
  return createElement(SettingsProvider, { initialSettings: DEFAULT_SETTINGS, children });
}

describe("useSessionDraft", () => {
  it("seeds settings from useSettings(), the same shape main's sessionSettingsFrom copies", () => {
    installFakeApi();

    const { result } = renderHook(() => useSessionDraft(), { wrapper });

    expect(result.current.settings).toEqual({
      audioMode: "both",
      captureDisplayId: null,
      transcriptionMode: "local-whisper",
      transcriptionModelId: "large-v3-turbo",
      reasoningMode: "gemini",
      localReasoningModelId: DEFAULT_SETTINGS.localReasoningModelId,
    });
  });

  it("setAudioMode changes the draft without writing back to global settings", () => {
    const state = installFakeApi();
    const { result } = renderHook(() => useSessionDraft(), { wrapper });

    act(() => result.current.setAudioMode("system"));

    expect(result.current.settings.audioMode).toBe("system");
    // The whole point of "per-session settings versus defaults" (spec): editing
    // the draft must never round-trip through window.api.settings.update.
    expect(state.settings.audioMode).toBe("both");
  });

  it("setCaptureDisplayId changes the draft without writing back to global settings", () => {
    const state = installFakeApi();
    const { result } = renderHook(() => useSessionDraft(), { wrapper });

    act(() => result.current.setCaptureDisplayId("7"));

    expect(result.current.settings.captureDisplayId).toBe("7");
    expect(state.settings.captureDisplayId).toBeNull();
  });

  it("setReasoningMode changes the draft without writing back to global settings", () => {
    const state = installFakeApi();
    const { result } = renderHook(() => useSessionDraft(), { wrapper });

    act(() => result.current.setReasoningMode("local-llama"));

    expect(result.current.settings.reasoningMode).toBe("local-llama");
    expect(state.settings.reasoningMode).toBe("gemini");
  });

  it("setLocalReasoningModel answers this session locally with that model, leaving the default alone", () => {
    const state = installFakeApi();
    const { result } = renderHook(() => useSessionDraft(), { wrapper });

    act(() => result.current.setLocalReasoningModel("qwen3.5-2b-instruct"));

    expect(result.current.settings.reasoningMode).toBe("local-llama");
    expect(result.current.settings.localReasoningModelId).toBe("qwen3.5-2b-instruct");
    expect(state.settings.localReasoningModelId).toBe(DEFAULT_SETTINGS.localReasoningModelId);
    expect(state.settings.reasoningMode).toBe("gemini");
  });

  it("defaults profileSlug to the first profile from useProfiles()", async () => {
    installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });

    const { result } = renderHook(() => useSessionDraft(), { wrapper });

    await waitFor(() => expect(result.current.profileSlug).toBe("acme-renewal-call"));
  });

  it("setProfileSlug lets the person override the default and sticks", async () => {
    installFakeApi({ profiles: [{ name: "Acme — renewal call" }, { name: "Beta corp" }] });

    const { result } = renderHook(() => useSessionDraft(), { wrapper });
    await waitFor(() => expect(result.current.profileSlug).toBe("acme-renewal-call"));

    act(() => result.current.setProfileSlug("beta-corp"));

    expect(result.current.profileSlug).toBe("beta-corp");
  });
});
