import { create } from "zustand";
import type { Locale } from "@invisible-assistant/i18n";
import { CURRENT_SETUP_VERSION } from "@shared/types";
import type {
  AnswerPreferences,
  AppSettings,
  AudioMode,
  CallAudioRetentionDays,
  ThemePreference,
  TranscriptionMode,
} from "@shared/types";

/**
 * The renderer's copy of the app's persisted preferences (ADR-0018).
 *
 * **The main process stays the single source of truth.** Every setter here
 * round-trips through `settings:update` IPC, main sanitizes the patch
 * (`src/main/infrastructure/settings-store.ts`), writes
 * `userData/settings.json`, and returns the result — which is what this
 * store then holds. A change made in the tray and one made in a window
 * converge on the same value because both go through the same file.
 *
 * **Why there is no `persist` middleware here**, which is the first thing
 * anyone reaching for zustand will look for: `persist` assumes the client
 * owns the state and keeps a copy in `localStorage`. Both halves are wrong
 * for this app. Main owns the state — it validates every write and is free
 * to hand back something other than what was asked for. And a renderer's
 * `localStorage` is invisible to main, which is the process that actually
 * *uses* these values: it decides whether to spawn `whisper-server` or the
 * sherpa child (`transcription/engines.ts`), which reasoning provider to
 * build (`ai/reasoning-provider.ts`), and it runs the post-session digest
 * from `bootstrap()` before any window exists at all
 * (`index.ts`'s `resumePendingDigests()`). A preference kept only in the
 * renderer would show one engine in the dropdown while main started the
 * other — the exact failure this app already shipped once and fixed
 * (`docs/handoffs/2026-09-22-transcription-state.md`).
 *
 * So the storage layer is main, reached over IPC, and each setter *is* the
 * write. The general, product-agnostic version of this rule lives in the
 * knowledge hub: `general-knowledge/architecture/client-state-persistence.md`.
 *
 * zustand earns its place on the other side of the boundary: this replaced a
 * React context whose value was a 13-dependency `useMemo` rebuilt on every
 * settings change, and it lets non-component code (`hydrateSettings` below)
 * read and write settings without a provider in the tree.
 */
interface SettingsState {
  /** `null` until {@link hydrateSettings} has run — see {@link useSettings}. */
  settings: AppSettings | null;
  setLocale: (locale: Locale) => Promise<void>;
  setTheme: (theme: ThemePreference) => Promise<void>;
  setAudioMode: (audioMode: AudioMode) => Promise<void>;
  setCaptureDisplayId: (captureDisplayId: string | null) => Promise<void>;
  setHasCompletedOnboarding: (hasCompletedOnboarding: boolean) => Promise<void>;
  /** Turns call-audio saving on or off. `acknowledgeConsent` also records that the person has seen the consent sheet. */
  setSaveCallAudio: (saveCallAudio: boolean, acknowledgeConsent?: boolean) => Promise<void>;
  setLiveCaptions: (liveCaptions: boolean) => Promise<void>;
  setSpeakerDiarizationEnabled: (speakerDiarizationEnabled: boolean) => Promise<void>;
  setCallAudioRetentionDays: (days: CallAudioRetentionDays) => Promise<void>;
  /**
   * The answer to the one-time "Save call audio" question (the setup wizard's
   * stage, or Home's sheet for people who updated), in one `settings:update`:
   * `"on"` saves audio and records consent, the facts having been on screen;
   * `"off"` (Continue with the switch off) keeps it off; `"skip"` ("Skip for
   * now", "Not now") changes nothing else. All three mark the question seen.
   */
  answerCallAudioPrompt: (answer: CallAudioPromptAnswer) => Promise<void>;
  /** The live rail's one-time "Saving audio" note was dismissed or timed out. */
  dismissCallAudioFirstStartNote: () => Promise<void>;
  setTranscriptionMode: (transcriptionMode: TranscriptionMode) => Promise<void>;
  /** Writes where answers run and with which model, in one `settings:update`; main refuses a choice the answering tree does not allow. */
  setAnswers: (answers: AnswerPreferences) => Promise<void>;
  /**
   * The setup wizard's one save ("Save as my default", NIW2-81): the
   * reviewed defaults, the setup version they answer, and the flag that stops
   * the wizard opening by itself — in a single `settings:update`, so a
   * half-written setup can never be read back. Writes preferences only: it
   * never downloads a model or starts an engine.
   */
  saveSetupDefaults: (defaults: SetupDefaults) => Promise<void>;
}

/** How the person answered the one-time "Save call audio" question. */
export type CallAudioPromptAnswer = "on" | "off" | "skip";

/** What the setup wizard reviews and saves as the person's defaults for new calls. */
export type SetupDefaults = Pick<
  AppSettings,
  "audioMode" | "transcriptionMode" | "answers" | "microphoneDeviceId"
>;

/** What a hydrated store looks like: the same shape, with `settings` known to be present. */
export type Settings = Omit<SettingsState, "settings"> & { settings: AppSettings };

export const useSettingsStore = create<SettingsState>((set) => {
  /**
   * Every setter is this one call. The patch goes to main, main decides what
   * the settings actually become, and the answer replaces local state —
   * never the optimistic patch, so a value main refused (an unknown model
   * id, a malformed accelerator) can never linger in the UI as if it had
   * been accepted.
   */
  const write = async (patch: Partial<AppSettings>): Promise<void> => {
    set({ settings: await window.api.settings.update(patch) });
  };

  return {
    settings: null,
    setLocale: (locale) => write({ locale }),
    setTheme: (theme) => write({ theme }),
    setAudioMode: (audioMode) => write({ audioMode }),
    setCaptureDisplayId: (captureDisplayId) => write({ captureDisplayId }),
    setHasCompletedOnboarding: (hasCompletedOnboarding) => write({ hasCompletedOnboarding }),
    setSaveCallAudio: (saveCallAudio, acknowledgeConsent = false) =>
      write(
        acknowledgeConsent
          ? { saveCallAudio, callAudioConsentAcknowledged: true }
          : { saveCallAudio },
      ),
    setCallAudioRetentionDays: (callAudioRetentionDays) => write({ callAudioRetentionDays }),
    setLiveCaptions: (liveCaptions) => write({ liveCaptions }),
    setSpeakerDiarizationEnabled: (speakerDiarizationEnabled) =>
      write({ speakerDiarizationEnabled }),
    answerCallAudioPrompt: (answer) =>
      write(
        answer === "on"
          ? { saveCallAudio: true, callAudioConsentAcknowledged: true, callAudioPromptSeen: true }
          : answer === "off"
            ? { saveCallAudio: false, callAudioPromptSeen: true }
            : { callAudioPromptSeen: true },
      ),
    dismissCallAudioFirstStartNote: () => write({ callAudioFirstStartNoteSeen: true }),
    setTranscriptionMode: (transcriptionMode) => write({ transcriptionMode }),
    setAnswers: (answers) => write({ answers }),
    saveSetupDefaults: (defaults) =>
      write({
        audioMode: defaults.audioMode,
        transcriptionMode: defaults.transcriptionMode,
        answers: defaults.answers,
        microphoneDeviceId: defaults.microphoneDeviceId,
        setupVersion: CURRENT_SETUP_VERSION,
        hasCompletedOnboarding: true,
      }),
  };
});

/**
 * Seeds the store with the settings main already read from disk.
 *
 * Called before the first paint rather than from an effect (`main.tsx`), for
 * the reason that module's own comment gives: settings decide the language
 * and the palette, so reading them after mount would flash the wrong ones.
 * That ordering is also what lets {@link useSettings} treat an unhydrated
 * store as a programming error rather than a state every component must
 * handle.
 *
 * Deliberately touches nothing but the store — no `window.api`, no
 * subscription — which is what lets a test seed settings without first
 * standing up a fake IPC bridge. Live updates are
 * {@link subscribeToSettings}'s separate job.
 */
export function hydrateSettings(settings: AppSettings): void {
  useSettingsStore.setState({ settings });
}

/** The live `settings:changed` subscription, so subscribing twice never leaves two. */
let unsubscribe: (() => void) | null = null;

/**
 * Follows main's own broadcasts, so a change made anywhere — the tray,
 * another window, a Settings page in a second surface — lands here too.
 *
 * Replaces its own previous subscription rather than adding one, so the
 * count this installs stays exactly one however many times it is called;
 * `i18n-root.test.tsx` asserts that count.
 */
export function subscribeToSettings(): void {
  unsubscribe?.();
  unsubscribe = window.api.settings.onChanged((next) => {
    useSettingsStore.setState({ settings: next });
  });
}

/**
 * The store, with `settings` narrowed to non-null.
 *
 * Throws when nothing has hydrated it yet — the same failure the old
 * `SettingsProvider` raised for a component mounted outside it, kept
 * deliberately. The alternative, seeding the store with a plausible-looking
 * default `AppSettings`, would mean a component could render somebody's
 * settings as English/system-theme/Whisper when they are none of those, and
 * nothing would say so.
 */
export function useSettings(): Settings {
  const store = useSettingsStore();
  if (store.settings === null) {
    throw new Error(
      "useSettings: settings have not been hydrated — call hydrateSettings() before rendering (see main.tsx).",
    );
  }
  return store as Settings;
}
