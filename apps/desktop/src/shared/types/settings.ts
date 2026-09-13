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
   * `docs/progress.md`'s Phase 4 entry.
   */
  hasCompletedOnboarding: boolean;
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
   * Which catalog Whisper model `local-whisper` transcription uses — chosen
   * in Settings (`models.select`), never prompted for at session start.
   * `TranscriptionService` reads this through a getter *when a session
   * starts*, not at construction, so a change here takes effect on the next
   * session while a session already running keeps the model it started with
   * (`src/main/transcription/transcription-service.ts`). Validated against
   * `catalogEntry` on read, never trusted as-is — see
   * `src/main/infrastructure/settings-store.ts`'s `sanitize()`.
   */
  transcriptionModelId: string;
  /**
   * Which `LLM_CATALOG` entry `local-llama` reasoning uses — chosen in
   * Settings' language-model control (Phase 11 Task 5), the exact
   * counterpart of `transcriptionModelId` above. `index.ts` reads this
   * field into *both* halves of `reasoning-provider.ts`'s own resolution
   * (C1, `final-review.md`): `computeLocalReasoningAvailable` judges the
   * entry it names, and `resolveReasoningProvider`'s
   * `ResolveReasoningProviderDeps.localReasoningModelId` carries the same
   * string id as `resolveLocalModelId`'s own fallback — so the availability
   * flag and the id an actual local run reports can never silently diverge,
   * because both are driven from this one field rather than each reaching
   * for its own idea of "the default entry". Validated against
   * `llmCatalogEntry` on read, never trusted as-is, mirroring
   * `transcriptionModelId`'s own `sanitize()` rule
   * (`src/main/infrastructure/settings-store.ts`) — a stored id may name any
   * catalog entry, verified or not, the same "not on disk yet is a
   * statement of intent" allowance the transcription model selection
   * already has.
   */
  localReasoningModelId: string;
  /**
   * Which engine manual Recap uses. Defaults to local so a recap never
   * spends cloud tokens unless chosen; a confidential profile is forced
   * local regardless (`resolveReasoningMode`).
   */
  recapReasoningMode: ReasoningMode;
  /**
   * Whether the person has opted in to sending telemetry. Off by default —
   * nothing is ever sent until this is explicitly turned on in Settings.
   */
  telemetryEnabled: boolean;
  /**
   * A UUID identifying this installation, never a person — minted once on
   * first launch and never regenerated afterwards. Read-only from the
   * renderer's point of view: it is deliberately absent from
   * `SETTINGS_PATCH_FIELDS` (`settings-validation.ts`) so no patch, however
   * it reaches `SettingsStore.update()`, can ever replace it. See
   * `src/main/infrastructure/settings-store.ts`'s constructor for how a
   * missing or malformed stored value is repaired and persisted before the
   * store is ever read.
   */
  deviceId: string;
}
