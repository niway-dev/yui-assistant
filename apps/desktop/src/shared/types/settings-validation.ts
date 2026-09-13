import { isLocale } from "@invisible-assistant/i18n";
import { catalogEntry } from "../models/catalog";
import { llmCatalogEntry } from "../models/llm-catalog";
import { isReasoningMode, isTranscriptionMode } from "./ai";
import { isAudioMode } from "./capture";
import { isThemePreference, type AppSettings } from "./settings";

/**
 * Every `AppSettings` field the renderer may change through
 * `settings:update`. `shortcuts` is deliberately absent — it goes through
 * its own dedicated IPC surface so a rebinding can re-register with
 * `globalShortcut` (see `AppSettings.shortcuts`'s own doc comment).
 *
 * `registerSettingsIpc` (`src/main/ipc/settings.ipc.ts`) and the renderer
 * test fake (`src/renderer/src/test/fake-api.ts`) both derive their
 * behaviour from this one list, not two independently maintained ones —
 * before this, the fake modelled no allow-list at all and accepted a field
 * (`localReasoningModelId`) the real handler silently dropped for an
 * entire task. A field left off this list is now dropped in both places at
 * once; a field added to this list without a validator below fails to
 * compile (`FIELD_VALIDATORS` is typed to require exactly this set).
 *
 * `deviceId` is deliberately absent: it identifies an installation, never a
 * person, and must stay stable across launches, so the renderer may read it
 * (`SettingsStore.get()`) but can never set it — a patch naming it is
 * silently dropped here, the same way an unlisted field is.
 */
export const SETTINGS_PATCH_FIELDS = [
  "locale",
  "theme",
  "audioMode",
  "captureDisplayId",
  "hasCompletedOnboarding",
  "transcriptionMode",
  "reasoningMode",
  "transcriptionModelId",
  "localReasoningModelId",
  "recapReasoningMode",
  "telemetryEnabled",
] as const satisfies readonly (keyof AppSettings)[];

type SettingsPatchField = (typeof SETTINGS_PATCH_FIELDS)[number];

const FIELD_VALIDATORS: { [K in SettingsPatchField]: (value: unknown) => value is AppSettings[K] } =
  {
    locale: (value): value is AppSettings["locale"] => isLocale(value),
    theme: (value): value is AppSettings["theme"] => isThemePreference(value),
    audioMode: (value): value is AppSettings["audioMode"] => isAudioMode(value),
    captureDisplayId: (value): value is AppSettings["captureDisplayId"] =>
      value === null || typeof value === "string",
    hasCompletedOnboarding: (value): value is AppSettings["hasCompletedOnboarding"] =>
      typeof value === "boolean",
    transcriptionMode: (value): value is AppSettings["transcriptionMode"] =>
      isTranscriptionMode(value),
    reasoningMode: (value): value is AppSettings["reasoningMode"] => isReasoningMode(value),
    transcriptionModelId: (value): value is AppSettings["transcriptionModelId"] =>
      typeof value === "string" && catalogEntry(value) !== null,
    // Validated against the catalog, not a closed enum — same rule as
    // `transcriptionModelId` above, against the LLM catalog instead.
    localReasoningModelId: (value): value is AppSettings["localReasoningModelId"] =>
      typeof value === "string" && llmCatalogEntry(value) !== null,
    recapReasoningMode: (value): value is AppSettings["recapReasoningMode"] =>
      isReasoningMode(value),
    telemetryEnabled: (value): value is AppSettings["telemetryEnabled"] =>
      typeof value === "boolean",
  };

/**
 * Trust nothing from the renderer, even though we wrote it: validate every
 * field a patch claims to set rather than casting it wholesale. A field not
 * in `SETTINGS_PATCH_FIELDS` is silently dropped (not an error — the
 * caller simply gets `{}` back for it); a field that *is* on the list but
 * carries an invalid value throws.
 */
export function validateSettingsPatch(patch: unknown): Partial<AppSettings> {
  if (typeof patch !== "object" || patch === null) {
    throw new Error("Settings patch must be an object");
  }
  const input = patch as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const field of SETTINGS_PATCH_FIELDS) {
    const value = input[field];
    if (value === undefined) continue;
    if (!FIELD_VALIDATORS[field](value)) {
      throw new Error(`Invalid value for settings field "${field}": ${String(value)}`);
    }
    result[field] = value;
  }
  return result as Partial<AppSettings>;
}

/**
 * Restricts a patch to the fields `settings:update` may ever change,
 * without validating each value. Used only by the renderer test fake
 * (`src/renderer/src/test/fake-api.ts`) in place of a blind object merge —
 * a test fixture is allowed to name a model id the shipped catalog does
 * not carry (e.g. a not-yet-verified entry, the same seam
 * `reasoning-provider.test.ts` uses), so the fake enforces *which fields*
 * are settable, sharing `SETTINGS_PATCH_FIELDS` with `validateSettingsPatch`
 * above, without re-deriving `validateSettingsPatch`'s stricter
 * catalog-membership rule for values.
 */
export function pickAllowedSettingsFields(patch: unknown): Partial<AppSettings> {
  if (typeof patch !== "object" || patch === null) return {};
  const input = patch as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const field of SETTINGS_PATCH_FIELDS) {
    if (input[field] !== undefined) result[field] = input[field];
  }
  return result as Partial<AppSettings>;
}
