import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CallRecordingIndicator } from "@renderer/features/recording/session-recorder";
import { hydrateSettings, useSettingsStore } from "@renderer/app/settings-store";
import { installFakeApi } from "@renderer/test/fake-api";
import { DEFAULT_SETTINGS } from "@renderer/test/render";
import { FIRST_SAVE_NOTE_MS, useFirstSaveNote } from "./use-first-save-note";

function renderNote(initial: CallRecordingIndicator, shown = true) {
  return renderHook(({ recording, shown }) => useFirstSaveNote(recording, shown), {
    initialProps: { recording: initial, shown },
  });
}

describe("useFirstSaveNote", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    installFakeApi({ settings: { callAudioFirstStartNoteSeen: false } });
    hydrateSettings({ ...DEFAULT_SETTINGS, callAudioFirstStartNoteSeen: false });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows on the first call that saves audio", () => {
    const { result } = renderNote("recording");
    expect(result.current.visible).toBe(true);
  });

  it("never shows on a call that does not save audio, and is not used up by it", () => {
    const update = vi.spyOn(window.api.settings, "update");
    const { result } = renderNote("off");

    act(() => vi.advanceTimersByTime(FIRST_SAVE_NOTE_MS + 1));

    expect(result.current.visible).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });

  it("hides after 10 s and is remembered, so the next saved call shows nothing", async () => {
    const { result } = renderNote("recording");

    await act(async () => {
      vi.advanceTimersByTime(FIRST_SAVE_NOTE_MS);
    });

    expect(result.current.visible).toBe(false);
    expect(useSettingsStore.getState().settings?.callAudioFirstStartNoteSeen).toBe(true);
    const next = renderNote("recording");
    expect(next.result.current.visible).toBe(false);
  });

  it("stays up until the 10 s are over", () => {
    const { result } = renderNote("recording");
    act(() => vi.advanceTimersByTime(FIRST_SAVE_NOTE_MS - 1));
    expect(result.current.visible).toBe(true);
  });

  it("stays through a pause: the call is still saving audio", () => {
    const { result, rerender } = renderNote("recording");
    rerender({ recording: "paused", shown: true });
    expect(result.current.visible).toBe(true);
  });

  it("is not used up while the slim rail hides it: the clock runs only on screen", async () => {
    const update = vi.spyOn(window.api.settings, "update");
    const { result, rerender } = renderNote("recording", false);

    await act(async () => {
      vi.advanceTimersByTime(FIRST_SAVE_NOTE_MS * 3);
    });

    expect(result.current.visible).toBe(false);
    expect(update).not.toHaveBeenCalled();

    rerender({ recording: "recording", shown: true });
    expect(result.current.visible).toBe(true);
    act(() => vi.advanceTimersByTime(FIRST_SAVE_NOTE_MS - 1));
    expect(result.current.visible).toBe(true);
  });

  it("Got it hides it at once and writes that it was seen", async () => {
    const update = vi.spyOn(window.api.settings, "update");
    const { result } = renderNote("recording");

    await act(async () => {
      result.current.dismiss();
    });

    expect(result.current.visible).toBe(false);
    expect(update).toHaveBeenCalledWith({ callAudioFirstStartNoteSeen: true });
  });

  it("never shows once it was seen", () => {
    hydrateSettings({ ...DEFAULT_SETTINGS, callAudioFirstStartNoteSeen: true });
    const { result } = renderNote("recording");
    expect(result.current.visible).toBe(false);
  });
});
