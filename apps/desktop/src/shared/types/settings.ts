import type { Locale } from "@invisible-assistant/i18n";
import type { ReasoningMode, TranscriptionMode } from "./ai";
import type { AudioMode } from "./capture";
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
   * The two independent axes (D14): which transcription/reasoning engine
   * this app prefers globally. `local-whisper` transcription runs for real;
   * `gemini-live` transcription does not exist yet. `local-llama`
   * reasoning's engine exists too now (Phase 11 Tasks 2-4 —
   * `llama-process.ts`, `local-provider.ts`, `reasoning-provider.ts`'s
   * `computeLocalReasoningAvailable`), but reports unavailable in every
   * real build today because no catalog entry is verified yet (Task 7) — a
   * profile can still be set to prefer it, it just cannot successfully
   * reason with it until then. A confidential profile always forces
   * `reasoningMode` to `local-llama` regardless of this preference
   * (D13/D14) — see
   * `@invisible-assistant/overlay-core/reasoning-selection`'s
   * `resolveReasoningMode`.
   */
  transcriptionMode: TranscriptionMode;
  reasoningMode: ReasoningMode;
  /**
   * Which `LLM_CATALOG` entry `local-llama` reasoning uses — chosen in
   * Settings' language-model control (Phase 11 Task 5). `index.ts` reads this
   * field into *both* halves of `reasoning-provider.ts`'s own resolution
   * (C1, `final-review.md`): `computeLocalReasoningAvailable` judges the
   * entry it names, and `resolveReasoningProvider`'s
   * `ResolveReasoningProviderDeps.localReasoningModelId` carries the same
   * string id as `resolveLocalModelId`'s own fallback — so the availability
   * flag and the id an actual local run reports can never silently diverge,
   * because both are driven from this one field rather than each reaching
   * for its own idea of "the default entry". Validated against
   * `llmCatalogEntry` on read, never trusted as-is
   * (`src/main/infrastructure/settings-store.ts`) — a stored id may name any
   * catalog entry, verified or not, because "not on disk yet" is a statement
   * of intent rather than an invalid selection.
   */
  localReasoningModelId: string;
  /**
   * Which engine manual Recap uses. Defaults to local so a recap never
   * spends cloud tokens unless chosen; a confidential profile is forced
   * local regardless (`resolveReasoningMode`).
   */
  recapReasoningMode: ReasoningMode;
  /**
   * The microphone capture starts on, by concrete device id (set in the setup
   * wizard's Audio step). `null` takes the system default at start, as before.
   * Never one of Chromium's `default`/`communications` aliases — they follow
   * the OS default, which is exactly what pinning a device avoids (owner
   * decision, 2026-10-13). If the saved device is not plugged in when a call
   * starts, capture falls back to the default rather than failing.
   */
  microphoneDeviceId: string | null;
}
