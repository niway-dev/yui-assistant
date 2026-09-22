import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_LLM_MODEL_ID,
  type AudioMode,
  type ReasoningMode,
  type SessionSettings,
  type TranscriptionMode,
} from "@shared/types";
import { useSettings } from "@renderer/app/settings-context";
import { useProfiles } from "@renderer/features/profiles/use-profiles";

/** The per-session copy of the defaults, edited in place and never written back (spec "Per-session settings versus defaults"). */
export interface SessionDraft {
  settings: SessionSettings;
  profileSlug: string;
  setProfileSlug(slug: string): void;
  setAudioMode(mode: AudioMode): void;
  /** The engine this session transcribes with (ADR-0017); Settings holds the default it starts from. */
  setTranscriptionMode(mode: TranscriptionMode): void;
  setCaptureDisplayId(id: string | null): void;
  setReasoningMode(mode: ReasoningMode): void;
  /** Answers this session with the given local model; Settings keeps the default. */
  setLocalReasoningModel(modelId: string): void;
}

/**
 * Home's own local copy of the capture/engine settings a session
 * cares about — seeded once from `useSettings().settings` through the same
 * shape main's own `sessionSettingsFrom` (`src/main/session/session-manager.ts`)
 * copies. That function is not imported here: the renderer never imports
 * main-process code, so these are the same fields, copied rather than
 * shared.
 *
 * Every edit stays in this hook's own `useState` and is never routed back
 * through `useSettings()`'s setters — a session's settings are a snapshot,
 * not a live mirror of the global defaults (spec "Per-session settings
 * versus defaults"): changing them here must never change what the next
 * session starts with.
 *
 * `profileSlug` defaults to the first profile `useProfiles()` resolves
 * (profiles load asynchronously, so this follows the list until the person
 * picks one explicitly — tracked by `touchedRef` so a later profile-list
 * refresh never silently overrides their choice).
 */
export function useSessionDraft(): SessionDraft {
  const { settings } = useSettings();
  const { profiles } = useProfiles();

  const [draft, setDraft] = useState<SessionSettings>(() => ({
    audioMode: settings.audioMode,
    captureDisplayId: settings.captureDisplayId,
    transcriptionMode: settings.transcriptionMode,
    reasoningMode: settings.reasoningMode,
    // `AppSettings.localReasoningModelId` is typed as always present, but a
    // settings record stored before the field existed (or read past the
    // store's own sanitize()) can still reach this hook without it — falling
    // back to the catalog default here keeps the draft's model id in sync
    // with `reasoningMode: "local-llama"` so the Answers select never shows
    // Gemini while the draft says local (P2-c review item).
    localReasoningModelId: settings.localReasoningModelId ?? DEFAULT_LLM_MODEL_ID,
  }));

  const [profileSlug, setProfileSlugState] = useState("");
  const touchedRef = useRef(false);

  useEffect(() => {
    if (!touchedRef.current && profileSlug === "" && profiles.length > 0) {
      setProfileSlugState(profiles[0]?.slug ?? "");
    }
  }, [profiles, profileSlug]);

  const setProfileSlug = useCallback((slug: string) => {
    touchedRef.current = true;
    setProfileSlugState(slug);
  }, []);

  const setAudioMode = useCallback((mode: AudioMode) => {
    setDraft((previous) => ({ ...previous, audioMode: mode }));
  }, []);

  const setTranscriptionMode = useCallback((mode: TranscriptionMode) => {
    setDraft((previous) => ({ ...previous, transcriptionMode: mode }));
  }, []);

  const setCaptureDisplayId = useCallback((id: string | null) => {
    setDraft((previous) => ({ ...previous, captureDisplayId: id }));
  }, []);

  const setReasoningMode = useCallback((mode: ReasoningMode) => {
    setDraft((previous) => ({ ...previous, reasoningMode: mode }));
  }, []);

  const setLocalReasoningModel = useCallback((modelId: string) => {
    setDraft((previous) => ({
      ...previous,
      reasoningMode: "local-llama",
      localReasoningModelId: modelId,
    }));
  }, []);

  return {
    settings: draft,
    profileSlug,
    setProfileSlug,
    setAudioMode,
    setTranscriptionMode,
    setCaptureDisplayId,
    setReasoningMode,
    setLocalReasoningModel,
  };
}
