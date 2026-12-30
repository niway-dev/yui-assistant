import { isLocale } from "@invisible-assistant/i18n";
import { llmCatalogEntry } from "../models/llm-catalog";
import { isAnswerPreferences, isSelectionAllowed } from "@invisible-assistant/domain/answering";
import { answeringTreeFor } from "./answering";
import { isTranscriptionMode } from "./ai";
import { isAudioMode } from "./capture";
import { isAliasDeviceId } from "./capture";
import { isCallAudioRetentionDays } from "./call-audio";
import { isSetupVersion, isThemePreference, type AppSettings } from "./settings";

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
 * (a local model id) the real handler silently dropped for an
 * entire task. A field left off this list is now dropped in both places at
 * once; a field added to this list without a validator below fails to
 * compile (`FIELD_VALIDATORS` is typed to require exactly this set).
 */
export const SETTINGS_PATCH_FIELDS = [
  "locale",
  "theme",
  "audioMode",
  "captureDisplayId",
  "hasCompletedOnboarding",
  "setupVersion",
  "transcriptionMode",
  "answers",
  "microphoneDeviceId",
  "saveCallAudio",
  "liveCaptions",
  "speakerDiarizationEnabled",
  "callAudioConsentAcknowledged",
  "callAudioRetentionDays",
  "callAudioPromptSeen",
  "callAudioFirstStartNoteSeen",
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
    setupVersion: (value): value is AppSettings["setupVersion"] => isSetupVersion(value),
    transcriptionMode: (value): value is AppSettings["transcriptionMode"] =>
      isTranscriptionMode(value),
    // The answering tree decides (ADR-0069): a coming-soon or disabled tier,
    // vendor or model is refused. A local model must be a catalog entry, not a
    // closed enum: a stored id may name any entry, verified or not.
    answers: (value): value is AppSettings["answers"] => {
      if (!isAnswerPreferences(value)) return false;
      const tree = answeringTreeFor(value);
      if (!isSelectionAllowed(tree, value)) return false;
      if (llmCatalogEntry(value.localModelId) === null) return false;
      if (value.tier === "LOCAL" && value.modelId !== value.localModelId) return false;
      if (
        value.tier === "BYOK" &&
        value.byokVendor !== undefined &&
        value.byokVendor !== value.vendor
      )
        return false;
      if (value.recap !== undefined) {
        if (!isSelectionAllowed(tree, value.recap)) return false;
        if (value.recap.tier === "LOCAL" && llmCatalogEntry(value.recap.modelId) === null)
          return false;
      }
      return true;
    },
    // `null` clears it; a string must be a concrete device, never an alias.
    microphoneDeviceId: (value): value is AppSettings["microphoneDeviceId"] =>
      value === null || (typeof value === "string" && !isAliasDeviceId(value)),
    saveCallAudio: (value): value is AppSettings["saveCallAudio"] => typeof value === "boolean",
    liveCaptions: (value): value is AppSettings["liveCaptions"] => typeof value === "boolean",
    speakerDiarizationEnabled: (value): value is AppSettings["speakerDiarizationEnabled"] =>
      typeof value === "boolean",
    callAudioConsentAcknowledged: (value): value is AppSettings["callAudioConsentAcknowledged"] =>
      typeof value === "boolean",
    callAudioRetentionDays: (value): value is AppSettings["callAudioRetentionDays"] =>
      isCallAudioRetentionDays(value),
    callAudioPromptSeen: (value): value is AppSettings["callAudioPromptSeen"] =>
      typeof value === "boolean",
    callAudioFirstStartNoteSeen: (value): value is AppSettings["callAudioFirstStartNoteSeen"] =>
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
