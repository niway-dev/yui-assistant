import { createElement, Fragment, type ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { hydrateSettings } from "@renderer/app/settings-store";
import { installFakeApi } from "@renderer/test/fake-api";
import { DEFAULT_SETTINGS } from "@renderer/test/render";
import { useSessionDraft } from "./use-session-draft";

/** No provider to stand up any more — seeding the store is a plain call (ADR-0018). */
function wrapper({ children }: { children: ReactNode }) {
  return createElement(Fragment, null, children);
}

describe("useSessionDraft", () => {
  beforeEach(() => {
    // Each case starts from the stored defaults, not from whatever the
    // previous one wrote — the store is a module singleton.
    hydrateSettings(DEFAULT_SETTINGS);
  });

  it("reads the stored settings, in the shape main's sessionSettingsFrom copies", () => {
    installFakeApi();

    const { result } = renderHook(() => useSessionDraft(), { wrapper });

    expect(result.current.settings).toEqual({
      audioMode: DEFAULT_SETTINGS.audioMode,
      captureDisplayId: DEFAULT_SETTINGS.captureDisplayId,
      transcriptionMode: DEFAULT_SETTINGS.transcriptionMode,
      transcriptionModelId: DEFAULT_SETTINGS.transcriptionModelId,
      reasoningMode: DEFAULT_SETTINGS.reasoningMode,
      localReasoningModelId: DEFAULT_SETTINGS.localReasoningModelId,
    });
  });

  /**
   * The rule that outlives these cases (ADR-0018): a choice made on Home is
   * remembered. Before this, Home edited a private copy that was thrown away
   * when the window closed, so the same engine had to be picked again every
   * session — and the stored value the *digest* resolves against stayed on
   * something nobody had chosen.
   */
  it("setAudioMode persists, so the next session starts with it", async () => {
    const state = installFakeApi();
    const { result } = renderHook(() => useSessionDraft(), { wrapper });

    act(() => result.current.setAudioMode("system"));

    await waitFor(() => expect(result.current.settings.audioMode).toBe("system"));
    expect(state.settings.audioMode).toBe("system");
  });

  it("setCaptureDisplayId persists", async () => {
    const state = installFakeApi();
    const { result } = renderHook(() => useSessionDraft(), { wrapper });

    act(() => result.current.setCaptureDisplayId("7"));

    await waitFor(() => expect(state.settings.captureDisplayId).toBe("7"));
    expect(result.current.settings.captureDisplayId).toBe("7");
  });

  it("setTranscription persists the engine and its model together", async () => {
    const state = installFakeApi();
    const { result } = renderHook(() => useSessionDraft(), { wrapper });

    act(() => result.current.setTranscription("local-parakeet"));

    await waitFor(() => expect(state.settings.transcriptionMode).toBe("local-parakeet"));
    expect(result.current.settings.transcriptionMode).toBe("local-parakeet");
  });

  it("setReasoningMode persists", async () => {
    const state = installFakeApi();
    const { result } = renderHook(() => useSessionDraft(), { wrapper });

    act(() => result.current.setReasoningMode("gemini"));

    await waitFor(() => expect(state.settings.reasoningMode).toBe("gemini"));
  });

  /**
   * One gesture, one meaning: picking a local model is also choosing to
   * answer locally. Both halves have to reach storage, or the digest reads a
   * local model id next to `reasoningMode: "gemini"`.
   */
  it("setLocalReasoningModel persists the model and moves the mode with it", async () => {
    const state = installFakeApi();
    hydrateSettings({ ...DEFAULT_SETTINGS, reasoningMode: "gemini" });
    const { result } = renderHook(() => useSessionDraft(), { wrapper });

    act(() => result.current.setLocalReasoningModel("qwen3.5-2b-instruct"));

    await waitFor(() => expect(state.settings.reasoningMode).toBe("local-llama"));
    expect(state.settings.localReasoningModelId).toBe("qwen3.5-2b-instruct");
    expect(result.current.settings.localReasoningModelId).toBe("qwen3.5-2b-instruct");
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

  /** The profile is not a stored preference — it is chosen per session, every session. */
  it("does not persist the profile", async () => {
    const state = installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
    const { result } = renderHook(() => useSessionDraft(), { wrapper });
    await waitFor(() => expect(result.current.profileSlug).toBe("acme-renewal-call"));

    expect(Object.keys(state.settings)).not.toContain("profileSlug");
  });
});
