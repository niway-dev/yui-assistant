import {
  BYOK_MODEL_ID_BY_VENDOR,
  selectionFromReasoningMode,
  type AnswerPreferences,
  type ReasoningMode,
} from "@shared/types";

/** The local catalog model answers run on whenever they run on this Mac. */
export function localModelOf(answers: AnswerPreferences): string {
  return answers.localModelId;
}

/** The main selection moved to a legacy reasoning mode; options, recap and the local model are kept. */
export function withReasoningMode(
  answers: AnswerPreferences,
  mode: ReasoningMode,
): AnswerPreferences {
  return { ...answers, ...selectionFromReasoningMode(mode, answers.localModelId) };
}

/**
 * The local model changes without moving the tier: `modelId` follows only when
 * the tier is LOCAL (invariant: LOCAL implies `modelId === localModelId`).
 */
export function withLocalModel(answers: AnswerPreferences, modelId: string): AnswerPreferences {
  return {
    ...answers,
    localModelId: modelId,
    ...(answers.tier === "LOCAL" ? { modelId } : {}),
  };
}

/** Answers on the given local model, moving the tier to LOCAL with it. */
export function withLocalAnswers(answers: AnswerPreferences, modelId: string): AnswerPreferences {
  return { ...answers, tier: "LOCAL", vendor: "LLAMA_CPP", modelId, localModelId: modelId };
}

/** Own key answers on a vendor's one model, moving the tier to BYOK with it. */
export function withByokVendor(
  answers: AnswerPreferences,
  vendor: keyof typeof BYOK_MODEL_ID_BY_VENDOR,
): AnswerPreferences {
  return { ...answers, tier: "BYOK", vendor, modelId: BYOK_MODEL_ID_BY_VENDOR[vendor] };
}

/** The recap choice moved to a legacy reasoning mode; dropped when it equals the main selection. */
export function withRecapMode(answers: AnswerPreferences, mode: ReasoningMode): AnswerPreferences {
  const recap = selectionFromReasoningMode(mode, answers.localModelId);
  const { recap: _previous, ...rest } = answers;
  const same =
    recap.tier === answers.tier &&
    recap.vendor === answers.vendor &&
    recap.modelId === answers.modelId;
  return same ? rest : { ...rest, recap };
}
