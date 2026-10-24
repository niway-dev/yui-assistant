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

/**
 * Recaps follow the answers: the recap is dropped, since an absent `recap`
 * means "same as answers" (ADR-0069 decision 6). A stored copy of the main
 * selection would go stale the moment the main selection moved.
 */
export function withRecapFollowingAnswers(answers: AnswerPreferences): AnswerPreferences {
  const { recap: _recap, ...rest } = answers;
  return rest;
}

/** The recap choice a two-way control can show: following the answers, on this Mac, or a legacy cloud choice neither describes (`null`). */
export function recapChoiceOf(answers: AnswerPreferences): "same" | "local" | null {
  const { recap } = answers;
  if (recap === undefined) return "same";
  if (recap.tier === "LOCAL") return "local";
  const same =
    recap.tier === answers.tier &&
    recap.vendor === answers.vendor &&
    recap.modelId === answers.modelId;
  return same ? "same" : null;
}
