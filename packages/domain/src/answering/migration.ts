import {
  ANSWER_PREFERENCES_VERSION,
  defaultAnswerPreferences,
  isAnswerSelection,
  isEffortLevel,
  isRecord,
  isVendorOfTier,
  type AnswerPreferences,
  type AnswerSelection,
} from "./preferences";
import { BYOK_MODEL_ID_BY_VENDOR } from "./registry";
import { isAnswerTier } from "./tiers";
import { isAnswerVendor } from "./vendors";

export interface LegacyAnswerFields {
  reasoningMode?: unknown;
  recapReasoningMode?: unknown;
  localReasoningModelId?: unknown;
}

export interface MigrationInput {
  answers?: unknown;
  legacy?: LegacyAnswerFields;
}

export interface MigrationDeps {
  defaultLocalModelId: string;
  isLocalModelId: (id: string) => boolean;
}

export interface MigrationResult {
  preferences: AnswerPreferences;
  /** What was converted or replaced, e.g. "reasoningMode:gemini"; null when nothing changed. */
  migratedFrom: string | null;
}

function isByokVendor(vendor: string): vendor is keyof typeof BYOK_MODEL_ID_BY_VENDOR {
  return vendor in BYOK_MODEL_ID_BY_VENDOR;
}

/** The vendor's own model id for BYOK, or the catalog check for LOCAL. Null when no rule applies. */
function expectedModelId(
  selection: AnswerSelection,
  deps: MigrationDeps,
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

interface StoredRecap {
  recap: AnswerSelection | undefined;
  reported: string | null;
}

/**
 * A stored recap is kept even when equal to the main selection. Its model is
 * corrected rather than the recap dropped: a dropped recap would silently
 * follow the main selection, which can be a cloud vendor. A LOCAL recap runs
 * on `localModelId`, so its `modelId` follows that id (the LOCAL invariant);
 * a BYOK recap takes the vendor's one model. Only an unrecognisable shape is
 * dropped, and that is reported.
 */
function copyRecap(raw: unknown, localModelId: string, deps: MigrationDeps): StoredRecap {
  if (raw === undefined) return { recap: undefined, reported: null };
  if (!isAnswerSelection(raw)) {
    return { recap: undefined, reported: `answers.recap:${describe(raw)}` };
  }
  const selection: AnswerSelection = { tier: raw.tier, vendor: raw.vendor, modelId: raw.modelId };
  if (selection.tier === "LOCAL") {
    if (selection.modelId === localModelId) return { recap: selection, reported: null };
    return {
      recap: { ...selection, modelId: localModelId },
      reported: `answers.recap.modelId:${describe(raw.modelId)}`,
    };
  }
  const rule = expectedModelId(selection, deps);
  if (rule && !rule.ok) {
    return {
      recap: { ...selection, modelId: rule.replacement },
      reported: `answers.recap.modelId:${describe(raw.modelId)}`,
    };
  }
  return { recap: selection, reported: null };
}

/** The model downloaded before `answers` existed, kept whatever the legacy mode was. */
function legacyLocalModelId(legacy: LegacyAnswerFields, deps: MigrationDeps): string {
  const stored = legacy.localReasoningModelId;
  return typeof stored === "string" && deps.isLocalModelId(stored)
    ? stored
    : deps.defaultLocalModelId;
}

function legacySelection(
  mode: unknown,
  legacy: LegacyAnswerFields,
  deps: MigrationDeps,
): AnswerSelection | null {
  if (mode === "local-llama") {
    return { tier: "LOCAL", vendor: "LLAMA_CPP", modelId: legacyLocalModelId(legacy, deps) };
  }
  if (mode === "gemini" || mode === "openai" || mode === "anthropic") {
    const vendor = mode === "gemini" ? "GEMINI" : mode === "openai" ? "OPENAI" : "ANTHROPIC";
    return { tier: "BYOK", vendor, modelId: BYOK_MODEL_ID_BY_VENDOR[vendor] };
  }
  return null;
}

interface StoredAnswers {
  preferences: AnswerPreferences | null;
  reported: string | null;
}

function readAnswers(
  answers: unknown,
  legacy: LegacyAnswerFields,
  deps: MigrationDeps,
): StoredAnswers {
  if (answers === undefined || answers === null) return { preferences: null, reported: null };
  if (!isRecord(answers))
    return { preferences: null, reported: `answers.version:${describe(answers)}` };
  if (answers.version !== ANSWER_PREFERENCES_VERSION) {
    return { preferences: null, reported: `answers.version:${describe(answers.version)}` };
  }
  const { tier, vendor, modelId } = answers;
  if (!isAnswerTier(tier)) return { preferences: null, reported: `answers.tier:${describe(tier)}` };
  if (!isAnswerVendor(vendor) || !isVendorOfTier(tier, vendor)) {
    return { preferences: null, reported: `answers.vendor:${describe(vendor)}` };
  }
  const hasModelId = typeof modelId === "string" && modelId.length > 0;
  let finalModelId = hasModelId ? modelId : "";
  let reported: string | null = null;
  const rule = expectedModelId({ tier, vendor, modelId: finalModelId }, deps);
  const storedLocal = answers.localModelId;
  const storedLocalOk = typeof storedLocal === "string" && deps.isLocalModelId(storedLocal);
  // Stored answers are authoritative, then a LOCAL main selection's own model (the shape
  // before `localModelId` existed), then the legacy field, then the default.
  const localModelId = storedLocalOk
    ? storedLocal
    : tier === "LOCAL" && hasModelId && deps.isLocalModelId(modelId)
      ? modelId
      : legacyLocalModelId(legacy, deps);
  if (tier === "LOCAL") {
    // Invariant: a LOCAL main selection always runs the local model.
    if (!hasModelId || modelId !== localModelId) {
      reported = `answers.modelId:${describe(modelId)}`;
    }
    finalModelId = localModelId;
  } else if (rule) {
    if (!hasModelId || !rule.ok) {
      finalModelId = rule.replacement;
      reported = `answers.modelId:${describe(modelId)}`;
    }
  } else if (!hasModelId) {
    return { preferences: null, reported: `answers.modelId:${describe(modelId)}` };
  }
  if (reported === null && !storedLocalOk) {
    reported = `answers.localModelId:${describe(storedLocal)}`;
  }
  const preferences: AnswerPreferences = {
    version: 1,
    tier,
    vendor,
    modelId: finalModelId,
    localModelId,
  };
  const options = copyOptions(answers.options);
  if (options) preferences.options = options;
  const recap = copyRecap(answers.recap, localModelId, deps);
  if (recap.recap) preferences.recap = recap.recap;
  return { preferences, reported: reported ?? recap.reported };
}

/**
 * Pure. Builds the result field by field and never spreads `input.answers`, so an unknown
 * field (a key, a token) cannot travel into the preferences.
 */
export function migrateAnswerPreferences(
  input: MigrationInput,
  deps: MigrationDeps,
): MigrationResult {
  const legacy = input.legacy ?? {};
  const stored = readAnswers(input.answers, legacy, deps);
  if (stored.preferences) {
    return { preferences: stored.preferences, migratedFrom: stored.reported };
  }

  const main = legacySelection(legacy.reasoningMode, legacy, deps);
  const localModelId = legacyLocalModelId(legacy, deps);
  const preferences: AnswerPreferences = main
    ? { version: 1, ...main, localModelId }
    : defaultAnswerPreferences(localModelId);
  // Kept even when equal to the main selection: a recap never silently follows
  // a later switch. A legacy file without a readable `recapReasoningMode` gets
  // an explicit local recap, which was that field's default: a recap never
  // spent cloud tokens unless chosen, and a cloud main selection must not
  // change that on upgrade. Only a file with neither field (a first run) has no
  // recap, so recaps follow the answers.
  const isLegacyFile =
    legacy.reasoningMode !== undefined || legacy.recapReasoningMode !== undefined;
  const legacyRecap = legacySelection(legacy.recapReasoningMode, legacy, deps);
  const recap =
    legacyRecap ??
    (isLegacyFile
      ? { tier: "LOCAL" as const, vendor: "LLAMA_CPP" as const, modelId: localModelId }
      : null);
  if (recap) preferences.recap = recap;

  let legacyReport: string | null = null;
  if (legacy.reasoningMode !== undefined) {
    legacyReport = `reasoningMode:${describe(legacy.reasoningMode)}`;
  } else if (legacy.recapReasoningMode !== undefined && legacyRecap === null) {
    legacyReport = `recapReasoningMode:${describe(legacy.recapReasoningMode)}`;
  }
  return { preferences, migratedFrom: stored.reported ?? legacyReport };
}
