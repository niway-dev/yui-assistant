import type { Locale } from "@invisible-assistant/i18n";
import type { AnswerPreferences } from "@invisible-assistant/domain/answering";
import type { TranscriptionMode } from "./ai";
import type { AudioMode } from "./capture";
import type { CallAudioRetentionDays } from "./call-audio";
import type { ShortcutSettings } from "./shortcuts";

/** Theme preference. "system" follows the OS; the renderer resolves it to light/dark. */
export const THEME_PREFERENCES = ["system", "light", "dark"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === "string" && (THEME_PREFERENCES as readonly string[]).includes(value);
}

/**
 * The guided setup's own version (NIW2-81). `setupVersion` records the last
 * version a person *saved* from the setup wizard; `0` means never. Bumped when
 * the wizard gains a question an earlier save could not have answered, so
 * Settings can say the setup is unfinished rather than pretending it is not.
 */
export const CURRENT_SETUP_VERSION = 1;

/** A stored or patched `setupVersion`: a whole number from `0` to the current version. */
export function isSetupVersion(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= CURRENT_SETUP_VERSION
  );
}

/** Everything the app persists between launches. Kept deliberately small. */
export interface AppSettings {
  locale: Locale;
  theme: ThemePreference;
  /**
   * User-rebindable global shortcuts. Changed only through the dedicated
   * `shortcuts:*` IPC surface (`src/main/ipc/shortcuts.ipc.ts`) — never
   * through the generic `settings:update`, which would persist a rebinding
   * without re-registering it with `globalShortcut`. See
   * `src/main/shortcuts/global-shortcuts.ts`.
   */
  shortcuts: ShortcutSettings;
  /**
   * Which channel(s) to capture — `09-reimplementation-reference.md` §2's
   * "Audio mode" setting. Purely a preference: it never implies a permission
   * was granted, and `computeCaptureChannelState` (`src/renderer/src/features/capture/capture-state.ts`)
   * is the one place that combines this with the real permission/acquisition
   * outcome.
   */
  audioMode: AudioMode;
  /**
   * The physical display to capture, chosen in Settings — never prompted for
   * at session start (`09` §3; `docs/execution-plan.md` Phase 4's exit
   * criteria). `null` means "use the primary display," the default until the
   * user picks one explicitly. A `String(Display.id)` (`src/main/capture/displays.ts`),
   * matched against `desktopCapturer`'s own (string) `display_id` only at the
   * moment capture actually starts — never persisted as, or compared to, a number.
   */
  captureDisplayId: string | null;
  /**
   * Whether the first-run onboarding flow (`src/renderer/src/features/onboarding/`)
   * has been shown. Re-enterable from Settings regardless of this flag — see
   * the Phase 4 entry: https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-4--permissions-capture-and-honest-status
   */
  hasCompletedOnboarding: boolean;
  /**
   * Which version of the guided setup wizard the person last saved
   * (`CURRENT_SETUP_VERSION`); `0` = never. Deliberately separate from
   * `hasCompletedOnboarding`, which only decides whether the wizard opens by
   * itself: someone who finished (or skipped) the old permission-only
   * onboarding has `hasCompletedOnboarding: true` and `setupVersion: 0`, and
   * must not be treated as set up (guided-setup spec, "Connections to the
   * existing code"). It records saved *preferences* only — never that a model
   * is downloaded or an engine is ready; those are read live.
   */
  setupVersion: number;
  /**
   * Which transcription engine this app prefers globally (D14). `local-whisper`
   * is retired in favour of Parakeet; `gemini-live` does not exist yet.
   */
  transcriptionMode: TranscriptionMode;
  /**
   * Where answers run and with which model: the tier, vendor and model of the
   * answering tree (ADR-0069), plus an optional recap choice and per-request
   * options. Never holds a key — those stay in `credentials.json`. Main sanitises
   * it on every read and write (`settings-store.ts`) and refuses a choice the
   * tree does not allow at `settings:update`. A confidential profile is always
   * answered locally regardless (`resolveReasoningMode`, D13/D14).
   */
  answers: AnswerPreferences;
  /**
   * The microphone capture starts on, by concrete device id (set in the setup
   * wizard's Audio step). `null` takes the system default at start, as before.
   * Never one of Chromium's `default`/`communications` aliases — they follow
   * the OS default, which is exactly what pinning a device avoids (owner
   * decision, 2026-10-13). If the saved device is not plugged in when a call
   * starts, capture falls back to the default rather than failing.
   */
  microphoneDeviceId: string | null;
  /**
   * "Save call audio" (Settings → Audio and screen). The default for new
   * calls; a profile's "Save audio: Always/Never" overrides it per call and a
   * session freezes the result as `SessionSettings.saveCallAudio`. Off by
   * default: listening (transcribing) and recording are two different things
   * and the second is opt-in (spec D4).
   */
  saveCallAudio: boolean;
  /**
   * Show the words of a sentence still being spoken as a provisional caption,
   * decoded on this machine. Off by default. The committed transcript is the
   * same either way.
   */
  liveCaptions: boolean;
  /**
   * Separate voices inside each capture channel and show speaker labels
   * (ADR-0096). Defaults to `true`; missing or corrupt stored values keep the
   * default, and only an explicit `false` turns it off.
   */
  speakerDiarizationEnabled: boolean;
  /**
   * `true` once the person has seen the one-time sheet that explains what
   * saving audio stores, where, for how long, and that telling participants
   * is their responsibility. Shown the first time `saveCallAudio` turns on.
   */
  callAudioConsentAcknowledged: boolean;
  /**
   * `true` once the "Save call audio" decision has been put to the person and
   * answered, whichever surface came first: the setup wizard's "Save call
   * audio" stage, or the one-time sheet on Home for people who finished setup
   * before that stage existed. "Skip for now" and "Not now" set only this; a
   * yes also sets `saveCallAudio` and `callAudioConsentAcknowledged`.
   */
  callAudioPromptSeen: boolean;
  /**
   * `true` once the live rail's one-time note ("Saving audio. Say so to the
   * people on the call if you need to.") has been dismissed with Got it or
   * has timed out on the first call that saved audio.
   */
  callAudioFirstStartNoteSeen: boolean;
  /**
   * "Keep call audio for" (Settings → Privacy and data): days before the
   * retention job deletes a call's audio files, transcript untouched; `null`
   * = until deleted by hand. Independent of transcript retention.
   */
  callAudioRetentionDays: CallAudioRetentionDays;
}
