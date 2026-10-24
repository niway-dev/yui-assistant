import {
  ANSWER_PREFERENCES_VERSION,
  defaultAnswerPreferences,
  isAnswerSelection,
  isByokVendor,
  isEffortLevel,
  isRecord,
  isVendorOfTier,
  type AnswerPreferences,
  type AnswerSelection,
  type ByokVendor,
} from "./preferences";
import { BYOK_MODEL_ID_BY_VENDOR } from "./registry";
import { isAnswerTier } from "./tiers";
import { isAnswerVendor } from "./vendors";

export interface StoredPreferencesDeps {
  defaultLocalModelId: string;
  isLocalModelId: (id: string) => boolean;
}

export interface StoredPreferencesResult {
  preferences: AnswerPreferences;
  /** What was replaced, e.g. "answers.modelId:gpt-old"; null when the stored value was used as is. */
  corrected: string | null;
}

/** The vendor's own model id for BYOK, or the catalog check for LOCAL. Null when no rule applies. */
function expectedModelId(
  selection: AnswerSelection,
  deps: StoredPreferencesDeps,
): { ok: boolean; replacement: string } | null {
  if (selection.tier === "LOCAL") {
    return {
      ok: deps.isLocalModelId(selection.modelId),
      replacement: deps.defaultLocalModelId,
    };
  }
  if (selection.tier === "BYOK" && isByokVendor(selection.vendor)) {
    const replacement = BYOK_MODEL_ID_BY_VENDOR[selection.vendor];
    return { ok: selection.modelId === replacement, replacement };
  }
  return null;
}

/**
 * Stringified and truncated so a stored blob cannot flood a log line. Never
 * `String(value)` on an object: a tampered file can carry `{"toString": 1}`,
 * which makes that throw, and one bad field must not reset every setting.
 */
function describe(value: unknown): string {
  const text =
    typeof value === "object"
      ? value === null
        ? "null"
        : Array.isArray(value)
          ? "array"
          : "object"
      : String(value);
  return text.slice(0, 40);
}

function copyOptions(options: unknown): AnswerPreferences["options"] {
  if (!isRecord(options)) return undefined;
  const result: NonNullable<AnswerPreferences["options"]> = {};
  for (const key of ["shortAnswer", "explanation"] as const) {
    const entry = options[key];
    if (!isRecord(entry)) continue;
    result[key] = isEffortLevel(entry.effort) ? { effort: entry.effort } : {};
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

interface StoredByokVendor {
  byokVendor: ByokVendor | undefined;
  corrected: string | null;
}

/**
 * The vendor Own key last ran on. A BYOK main selection defines it (the
 * invariant), so a stored value that disagrees is replaced and reported; a
 * file written before the field existed gets it filled unreported. Elsewhere a
 * valid stored vendor is kept, an absent one stays absent, and anything else
 * is dropped and reported.
 */
function copyByokVendor(raw: unknown, tier: string, vendor: string): StoredByokVendor {
  if (tier === "BYOK" && isByokVendor(vendor)) {
    if (raw === undefined || raw === vendor) return { byokVendor: vendor, corrected: null };
    return { byokVendor: vendor, corrected: `answers.byokVendor:${describe(raw)}` };
  }
  if (raw === undefined) return { byokVendor: undefined, corrected: null };
  if (isByokVendor(raw)) return { byokVendor: raw, corrected: null };
  return { byokVendor: undefined, corrected: `answers.byokVendor:${describe(raw)}` };
}

interface StoredRecap {
  recap: AnswerSelection | undefined;
  corrected: string | null;
}

/**
 * A stored recap is kept even when equal to the main selection. Its model is
 * corrected rather than the recap dropped: a dropped recap would silently
 * follow the main selection, which can be a cloud vendor. A LOCAL recap runs
 * on `localModelId`, so its `modelId` follows that id (the LOCAL invariant);
 * a BYOK recap takes the vendor's one model. Only an unrecognisable shape is
 * dropped, and that is reported.
 */
function copyRecap(raw: unknown, localModelId: string, deps: StoredPreferencesDeps): StoredRecap {
  if (raw === undefined) return { recap: undefined, corrected: null };
  if (!isAnswerSelection(raw)) {
    return { recap: undefined, corrected: `answers.recap:${describe(raw)}` };
  }
  const selection: AnswerSelection = { tier: raw.tier, vendor: raw.vendor, modelId: raw.modelId };
  if (selection.tier === "LOCAL") {
    if (selection.modelId === localModelId) return { recap: selection, corrected: null };
    return {
      recap: { ...selection, modelId: localModelId },
      corrected: `answers.recap.modelId:${describe(raw.modelId)}`,
    };
  }
  const rule = expectedModelId(selection, deps);
  if (rule && !rule.ok) {
    return {
      recap: { ...selection, modelId: rule.replacement },
      corrected: `answers.recap.modelId:${describe(raw.modelId)}`,
    };
  }
  return { recap: selection, corrected: null };
}

/**
 * Reads a stored `answers` value (from `settings.json` or a session record)
 * back into preferences the registry and the catalog accept today. Pure.
 *
 * A file on disk is untrusted: it can be hand-edited, corrupted, or name a
 * model the catalog has since retired. Each field is checked on its own and
 * corrected with the nearest valid value rather than the whole object being
 * reset; what changed is reported in `corrected` for the log. Only a value
 * with no usable tier or vendor falls back to the local default. Nothing is
 * stored yet means the local default, reported as nothing.
 *
 * Builds the result field by field and never spreads the stored object, so
 * an unknown field (a key, a token) cannot travel into the preferences.
 */
export function readStoredAnswerPreferences(
  stored: unknown,
  deps: StoredPreferencesDeps,
): StoredPreferencesResult {
  const fallback = defaultAnswerPreferences(deps.defaultLocalModelId);
  if (stored === undefined || stored === null) return { preferences: fallback, corrected: null };
  if (!isRecord(stored)) return { preferences: fallback, corrected: `answers:${describe(stored)}` };
  if (stored.version !== ANSWER_PREFERENCES_VERSION) {
    return { preferences: fallback, corrected: `answers.version:${describe(stored.version)}` };
  }
  const { tier, vendor, modelId } = stored;
  if (!isAnswerTier(tier)) {
    return { preferences: fallback, corrected: `answers.tier:${describe(tier)}` };
  }
  if (!isAnswerVendor(vendor) || !isVendorOfTier(tier, vendor)) {
    return { preferences: fallback, corrected: `answers.vendor:${describe(vendor)}` };
  }

  let corrected: string | null = null;
  const storedLocal = stored.localModelId;
  const storedLocalOk = typeof storedLocal === "string" && deps.isLocalModelId(storedLocal);
  const localModelId = storedLocalOk ? storedLocal : deps.defaultLocalModelId;
  if (!storedLocalOk) corrected = `answers.localModelId:${describe(storedLocal)}`;

  const hasModelId = typeof modelId === "string" && modelId.length > 0;
  let finalModelId = hasModelId ? modelId : "";
  if (tier === "LOCAL") {
    // Invariant: a LOCAL main selection always runs the local model.
    if (modelId !== localModelId) corrected ??= `answers.modelId:${describe(modelId)}`;
    finalModelId = localModelId;
  } else {
    const rule = expectedModelId({ tier, vendor, modelId: finalModelId }, deps);
    if (rule) {
      if (!hasModelId || !rule.ok) {
        finalModelId = rule.replacement;
        corrected ??= `answers.modelId:${describe(modelId)}`;
      }
    } else if (!hasModelId) {
      return { preferences: fallback, corrected: `answers.modelId:${describe(modelId)}` };
    }
  }

  const preferences: AnswerPreferences = {
    version: 1,
    tier,
    vendor,
    modelId: finalModelId,
    localModelId,
  };
  const byok = copyByokVendor(stored.byokVendor, tier, vendor);
  if (byok.byokVendor !== undefined) preferences.byokVendor = byok.byokVendor;
  corrected ??= byok.corrected;
  const options = copyOptions(stored.options);
  if (options) preferences.options = options;
  const recap = copyRecap(stored.recap, localModelId, deps);
  if (recap.recap) preferences.recap = recap.recap;
  return { preferences, corrected: corrected ?? recap.corrected };
}
