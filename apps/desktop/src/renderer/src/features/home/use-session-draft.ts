import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_LLM_MODEL_ID,
  type AudioMode,
  type ReasoningMode,
  type SessionSettings,
  type TranscriptionMode,
} from "@shared/types";
import { useSettings } from "@renderer/app/settings-store";
import { useProfiles } from "@renderer/features/profiles/use-profiles";

/** What Home offers before a session starts: the stored settings the session will run with, plus the profile. */
export interface SessionDraft {
  settings: SessionSettings;
  profileSlug: string;
  setProfileSlug(slug: string): void;
  setAudioMode(mode: AudioMode): void;
  /**
   * The engine *and* model this session transcribes with (ADR-0017). One
   * setter, because they are one choice on Home: "Whisper" alone does not say
   * whether it hears 99 languages or only English. `modelId` is ignored by
   * engines that ship a single model.
   */
  setTranscription(mode: TranscriptionMode, modelId?: string): void;
  setCaptureDisplayId(id: string | null): void;
  setReasoningMode(mode: ReasoningMode): void;
  /** Answers with the given local model, moving the mode with it. */
  setLocalReasoningModel(modelId: string): void;
}

/**
 * Home's capture/engine controls, over the stored settings themselves.
 *
 * **These choices are remembered** (ADR-0018). Until 2026-09-24 this hook
 * kept a private `useState` copy seeded from settings and deliberately never
 * wrote back, so Home was a per-session override and the stored defaults
 * only ever changed in Settings. In practice that second screen went
 * unfound: every session began by re-picking the same engine and the same
 * local model, while the stored defaults kept values their owner had never
 * chosen. That is also what broke the post-session summary — the digest
 * resolves against *stored* values, not against what someone typed into Home
 * before a call, so a session that ran entirely on this machine still tried
 * to summarise itself through Gemini and failed for want of an API key
 * (ADR-0019). Writing the choice down fixes both, and it is what "pick up
 * where you left off" already implies everywhere else on this screen.
 *
 * A session is still a *snapshot*: `session:start` copies these values into
 * the session's own `session.json`, and changing a setting mid-call cannot
 * reach the session already running (`session-manager.ts`'s
 * `sessionSettingsFrom`). That is the guarantee the old private copy was
 * protecting, and it lives in main, where it holds no matter what this
 * screen does.
 *
 * Each setter therefore goes through `useSettings()` — over IPC to main,
 * which sanitises and persists it. The renderer keeps no second copy of a
 * preference; `settings-store.ts`'s own comment explains why there is no
 * `persist` middleware under it.
 *
 * `profileSlug` is the exception, because it is not a stored preference at
 * all. It defaults to the first profile `useProfiles()` resolves (profiles
 * load asynchronously, so this follows the list until the person picks one
 * explicitly — tracked by `touchedRef` so a later profile-list refresh never
 * silently overrides their choice).
 */
export function useSessionDraft(): SessionDraft {
  const {
    settings,
    setAudioMode,
    setTranscription,
    setCaptureDisplayId,
    setReasoningMode,
    setLocalReasoningModelId,
  } = useSettings();
  const { profiles } = useProfiles();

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

  /**
   * Picking a local model also moves the mode to `local-llama` — one gesture,
   * one meaning. Awaited in order rather than fired together so the stored
   * settings never sit, even briefly, naming a local model while still
   * answering with Gemini.
   */
  const setLocalReasoningModel = useCallback(
    (modelId: string) => {
      void setLocalReasoningModelId(modelId).then(() => setReasoningMode("local-llama"));
    },
    [setLocalReasoningModelId, setReasoningMode],
  );

  // The same fields, in the same shape, main's own `sessionSettingsFrom`
  // (`src/main/session/session-manager.ts`) copies into `session.json`. That
  // function is not imported here: the renderer never imports main-process
  // code, so these are the same fields, copied rather than shared.
  const sessionSettings = useMemo<SessionSettings>(
    () => ({
      audioMode: settings.audioMode,
      captureDisplayId: settings.captureDisplayId,
      transcriptionMode: settings.transcriptionMode,
      transcriptionModelId: settings.transcriptionModelId,
      reasoningMode: settings.reasoningMode,
      // `AppSettings.localReasoningModelId` is typed as always present, but a
      // settings record stored before the field existed (or read past the
      // store's own sanitize()) can still reach here without it — falling
      // back to the catalog default keeps the Answers select from showing
      // Gemini while the settings say local (P2-c review item).
      localReasoningModelId: settings.localReasoningModelId ?? DEFAULT_LLM_MODEL_ID,
    }),
    [settings],
  );

  return {
    settings: sessionSettings,
    profileSlug,
    setProfileSlug,
    setAudioMode: (mode) => void setAudioMode(mode),
    setTranscription: (mode, modelId) => void setTranscription(mode, modelId),
    setCaptureDisplayId: (id) => void setCaptureDisplayId(id),
    setReasoningMode: (mode) => void setReasoningMode(mode),
    setLocalReasoningModel,
  };
}
