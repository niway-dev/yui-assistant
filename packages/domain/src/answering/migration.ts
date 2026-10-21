import {
  defaultAnswerPreferences,
  isVendorOfTier,
  type AnswerPreferences,
  type AnswerSelection,
} from "./preferences";
import { EFFORT_LEVELS, type EffortLevel } from "./options";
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

type Record_ = Record<string, unknown>;

function isRecord(value: unknown): value is Record_ {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isEffortLevel(value: unknown): value is EffortLevel {
  return Object.values(EFFORT_LEVELS).some((level) => level === value);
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

function describe(value: unknown): string {
  return typeof value === "string" ? value : (JSON.stringify(value) ?? String(value));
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

/** A stored recap is kept only when fully valid; anything else is dropped. */
function copyRecap(raw: unknown, deps: MigrationDeps): AnswerSelection | undefined {
  if (!isRecord(raw)) return undefined;
  const { tier, vendor, modelId } = raw;
  if (!isAnswerTier(tier) || !isAnswerVendor(vendor) || !isVendorOfTier(tier, vendor)) {
    return undefined;
  }
  if (typeof modelId !== "string" || modelId.length === 0) return undefined;
  const selection: AnswerSelection = { tier, vendor, modelId };
  const rule = expectedModelId(selection, deps);
  if (rule && !rule.ok) return undefined;
  return selection;
}

function legacySelection(
  mode: unknown,
  legacy: LegacyAnswerFields,
  deps: MigrationDeps,
): AnswerSelection | null {
  if (mode === "local-llama") {
    const stored = legacy.localReasoningModelId;
    const modelId =
      typeof stored === "string" && deps.isLocalModelId(stored) ? stored : deps.defaultLocalModelId;
    return { tier: "LOCAL", vendor: "LLAMA_CPP", modelId };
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

function readAnswers(answers: unknown, deps: MigrationDeps): StoredAnswers {
  if (answers === undefined || answers === null) return { preferences: null, reported: null };
  if (!isRecord(answers))
    return { preferences: null, reported: `answers.tier:${describe(answers)}` };
  const { tier, vendor, modelId } = answers;
  if (!isAnswerTier(tier)) return { preferences: null, reported: `answers.tier:${describe(tier)}` };
  if (!isAnswerVendor(vendor) || !isVendorOfTier(tier, vendor)) {
    return { preferences: null, reported: `answers.vendor:${describe(vendor)}` };
  }
  const hasModelId = typeof modelId === "string" && modelId.length > 0;
  let finalModelId = hasModelId ? modelId : "";
  let reported: string | null = null;
  const rule = expectedModelId({ tier, vendor, modelId: finalModelId }, deps);
  if (rule) {
    if (!hasModelId || !rule.ok) {
      finalModelId = rule.replacement;
      reported = `answers.modelId:${describe(modelId)}`;
    }
  } else if (!hasModelId) {
    return { preferences: null, reported: `answers.modelId:${describe(modelId)}` };
  }
  const preferences: AnswerPreferences = { version: 1, tier, vendor, modelId: finalModelId };
  const options = copyOptions(answers.options);
  if (options) preferences.options = options;
  const recap = copyRecap(answers.recap, deps);
  if (recap && !sameSelection(recap, preferences)) preferences.recap = recap;
  return { preferences, reported };
}

function sameSelection(a: AnswerSelection, b: AnswerSelection): boolean {
  return a.tier === b.tier && a.vendor === b.vendor && a.modelId === b.modelId;
}

/**
 * Pure. Builds the result field by field and never spreads `input.answers`, so an unknown
 * field (a key, a token) cannot travel into the preferences.
 */
export function migrateAnswerPreferences(
  input: MigrationInput,
  deps: MigrationDeps,
): MigrationResult {
  const stored = readAnswers(input.answers, deps);
  if (stored.preferences) {
    return { preferences: stored.preferences, migratedFrom: stored.reported };
  }

  const legacy = input.legacy ?? {};
  const main = legacySelection(legacy.reasoningMode, legacy, deps);
  const recap = legacySelection(legacy.recapReasoningMode, legacy, deps);
  const preferences: AnswerPreferences = main
    ? { version: 1, ...main }
    : defaultAnswerPreferences(deps.defaultLocalModelId);
  if (recap && !sameSelection(recap, preferences)) preferences.recap = recap;

  const legacyReport = main ? `reasoningMode:${describe(legacy.reasoningMode)}` : null;
  return { preferences, migratedFrom: stored.reported ?? legacyReport };
}
