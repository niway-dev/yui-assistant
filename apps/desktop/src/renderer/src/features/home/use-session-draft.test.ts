import { createElement, type ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SettingsProvider } from "@renderer/app/settings-context";
import { installFakeApi } from "@renderer/test/fake-api";
import { SHORTCUT_DEFINITIONS, type AppSettings, type ShortcutSettings } from "@shared/types";
import { useSessionDraft } from "./use-session-draft";

const SHORTCUTS: ShortcutSettings = Object.fromEntries(
  SHORTCUT_DEFINITIONS.map((definition) => [definition.action, definition.macAccelerator]),
) as ShortcutSettings;

const SETTINGS: AppSettings = {
  locale: "en",
  theme: "system",
  shortcuts: SHORTCUTS,
  audioMode: "both",
  captureDisplayId: null,
  hasCompletedOnboarding: true,
  transcriptionMode: "local-whisper",
  reasoningMode: "gemini",
};

/** `renderHook`'s `wrapper` is called with only `{ children }` — `SettingsProvider` also needs
 * `initialSettings`, so this closes over the fixed `SETTINGS` above rather than passing it directly. */
function wrapper({ children }: { children: ReactNode }) {
  return createElement(SettingsProvider, { initialSettings: SETTINGS, children });
}

describe("useSessionDraft", () => {
  it("seeds settings from useSettings(), the same four-field shape main's sessionSettingsFrom copies", () => {
    installFakeApi();

    const { result } = renderHook(() => useSessionDraft(), { wrapper });

    expect(result.current.settings).toEqual({
      audioMode: "both",
      captureDisplayId: null,
      transcriptionMode: "local-whisper",
      reasoningMode: "gemini",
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
