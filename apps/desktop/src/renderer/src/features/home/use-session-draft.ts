import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  resolveSaveCallAudio,
  type AppSettings,
  type AudioMode,
  type ProfileAudioSaving,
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
  setTranscription(mode: TranscriptionMode): void;
  setCaptureDisplayId(id: string | null): void;
}

/**
 * The settings a new call on a profile runs with: the stored defaults, with
 * `saveCallAudio` resolved against the profile's override. Home's draft and
 * History's "New call with this profile" share it.
 */
export function draftSessionSettings(
  settings: Pick<
    AppSettings,
    "audioMode" | "captureDisplayId" | "transcriptionMode" | "answers" | "saveCallAudio"
  >,
  audioSaving: ProfileAudioSaving | undefined,
): SessionSettings {
  return {
    audioMode: settings.audioMode,
    captureDisplayId: settings.captureDisplayId,
    transcriptionMode: settings.transcriptionMode,
    answers: settings.answers,
    saveCallAudio: resolveSaveCallAudio(settings.saveCallAudio, audioSaving),
  };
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
  const { settings, setAudioMode, setTranscriptionMode, setCaptureDisplayId } = useSettings();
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

  // The same fields, in the same shape, main's own `sessionSettingsFrom`
  // (`src/main/session/session-manager.ts`) copies into `session.json`. That
  // function is not imported here: the renderer never imports main-process
  // code, so these are the same fields, copied rather than shared.
  // `saveCallAudio` is resolved against the picked profile's override
  // (`always`/`never` beat the global switch), then frozen into the session.
  const audioSaving = profiles.find((profile) => profile.slug === profileSlug)?.audioSaving;
  const sessionSettings = useMemo<SessionSettings>(
    () => draftSessionSettings(settings, audioSaving),
    [settings, audioSaving],
  );

  return {
    settings: sessionSettings,
    profileSlug,
    setProfileSlug,
    setAudioMode: (mode) => void setAudioMode(mode),
    setTranscription: (mode) => void setTranscriptionMode(mode),
    setCaptureDisplayId: (id) => void setCaptureDisplayId(id),
  };
}
