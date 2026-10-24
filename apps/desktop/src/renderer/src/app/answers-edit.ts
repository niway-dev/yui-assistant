import {
  BYOK_MODEL_ID_BY_VENDOR,
  isByokVendor,
  selectionFromReasoningMode,
  type AnswerPreferences,
  type ReasoningMode,
} from "@shared/types";

/** The local catalog model answers run on whenever they run on this Mac. */
export function localModelOf(answers: AnswerPreferences): string {
  return answers.localModelId;
}

/**
 * The local model changes without moving the tier: `modelId` follows only when
 * the tier is LOCAL (invariant: LOCAL implies `modelId === localModelId`), and
 * so does a LOCAL recap, which runs on that same model.
 */
export function withLocalModel(answers: AnswerPreferences, modelId: string): AnswerPreferences {
  return {
    ...answers,
    localModelId: modelId,
    ...(answers.tier === "LOCAL" ? { modelId } : {}),
    ...(answers.recap?.tier === "LOCAL" ? { recap: { ...answers.recap, modelId } } : {}),
  };
}

/**
 * Answers on the given local model, moving the tier to LOCAL with it. An Own
 * key vendor being left is remembered, so choosing Own key again returns to it.
 */
export function withLocalAnswers(answers: AnswerPreferences, modelId: string): AnswerPreferences {
  const byokVendor = isByokVendor(answers.vendor) ? answers.vendor : answers.byokVendor;
  return {
    ...answers,
    tier: "LOCAL",
    vendor: "LLAMA_CPP",
    modelId,
    localModelId: modelId,
    ...(byokVendor === undefined ? {} : { byokVendor }),
  };
}

/**
 * Own key answers on a vendor's one model, moving the tier to BYOK with it and
 * remembering the vendor, so a later trip through This Mac comes back to it.
 */
export function withByokVendor(
  answers: AnswerPreferences,
  vendor: keyof typeof BYOK_MODEL_ID_BY_VENDOR,
): AnswerPreferences {
  return {
    ...answers,
    tier: "BYOK",
    vendor,
    modelId: BYOK_MODEL_ID_BY_VENDOR[vendor],
    byokVendor: vendor,
  };
}

/** The recap choice moved to a legacy reasoning mode; stored as chosen, even when it equals the main selection. */
export function withRecapMode(answers: AnswerPreferences, mode: ReasoningMode): AnswerPreferences {
  return { ...answers, recap: selectionFromReasoningMode(mode, answers.localModelId) };
}
