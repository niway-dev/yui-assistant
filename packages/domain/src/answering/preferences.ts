import { EFFORT_LEVELS, type EffortLevel } from "./options";
import { ANSWER_TIER_INFO, BYOK_MODEL_ID_BY_VENDOR, type TierInfo } from "./registry";
import { isAnswerTier, type AnswerTier } from "./tiers";
import { isAnswerVendor, type AnswerVendor } from "./vendors";

export const ANSWER_PREFERENCES_VERSION = 1;

export interface AnswerSelection {
  tier: AnswerTier;
  vendor: AnswerVendor;
  modelId: string;
}

/** A vendor of the BYOK tier: one whose key the person keeps on this device. */
export type ByokVendor = keyof typeof BYOK_MODEL_ID_BY_VENDOR;

export function isByokVendor(vendor: unknown): vendor is ByokVendor {
  return typeof vendor === "string" && vendor in BYOK_MODEL_ID_BY_VENDOR;
}

export interface AnswerPreferences extends AnswerSelection {
  version: 1;
  /**
   * The local model used whenever answers run on this Mac: the LOCAL tier, a confidential
   * profile, or the fallback for a coming-soon or disabled choice. `modelId` stays the
   * chosen vendor's model. Invariant: `tier === "LOCAL"` implies `modelId === localModelId`.
   */
  localModelId: string;
  /**
   * The vendor Own key last ran on, kept while answers run elsewhere so that choosing Own
   * key again lands back on it rather than on a default. Absent until Own key is first
   * chosen. Invariant: `tier === "BYOK"` implies `byokVendor === vendor`.
   */
  byokVendor?: ByokVendor;
  options?: Partial<Record<"shortAnswer" | "explanation", { effort?: EffortLevel }>>;
  recap?: AnswerSelection;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isEffortLevel(value: unknown): value is EffortLevel {
  return Object.values(EFFORT_LEVELS).some((level) => level === value);
}

/** True when the vendor is listed under the tier in the registry. */
export function isVendorOfTier(tier: AnswerTier, vendor: AnswerVendor): boolean {
  const info: TierInfo = ANSWER_TIER_INFO[tier];
  return info.vendors.includes(vendor);
}

export function isAnswerSelection(value: unknown): value is AnswerSelection {
  return (
    isRecord(value) &&
    isAnswerTier(value.tier) &&
    isAnswerVendor(value.vendor) &&
    isVendorOfTier(value.tier, value.vendor) &&
    typeof value.modelId === "string" &&
    value.modelId.length > 0
  );
}

function hasValidOptions(options: unknown): boolean {
  if (!isRecord(options)) return false;
  for (const key of ["shortAnswer", "explanation"] as const) {
    const entry = options[key];
    if (entry === undefined) continue;
    if (!isRecord(entry)) return false;
    if (entry.effort !== undefined && !isEffortLevel(entry.effort)) return false;
  }
  return true;
}

/**
 * Structural guard. Unknown fields are ignored on purpose: secrets are kept out of the
 * preferences by construction (the migration copies field by field), not by this guard.
 */
export function isAnswerPreferences(value: unknown): value is AnswerPreferences {
  if (!isRecord(value) || value.version !== ANSWER_PREFERENCES_VERSION) return false;
  if (!isAnswerSelection(value)) return false;
  if (typeof value.localModelId !== "string" || value.localModelId.length === 0) return false;
  if (value.byokVendor !== undefined && !isByokVendor(value.byokVendor)) return false;
  if (value.options !== undefined && !hasValidOptions(value.options)) return false;
  if (value.recap !== undefined && !isAnswerSelection(value.recap)) return false;
  return true;
}

export function defaultAnswerPreferences(localModelId: string): AnswerPreferences {
  return { version: 1, tier: "LOCAL", vendor: "LLAMA_CPP", modelId: localModelId, localModelId };
}
