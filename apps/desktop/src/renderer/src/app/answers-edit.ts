import {
  DEFAULT_LLM_MODEL_ID,
  selectionFromReasoningMode,
  type AnswerPreferences,
  type ReasoningMode,
} from "@shared/types";

/** The local catalog model the preferences name, or the catalog default when the choice is not local. */
export function localModelOf(answers: AnswerPreferences): string {
  return answers.tier === "LOCAL" ? answers.modelId : DEFAULT_LLM_MODEL_ID;
}

/** The main selection moved to a legacy reasoning mode; options and the recap choice are kept. */
export function withReasoningMode(
  answers: AnswerPreferences,
  mode: ReasoningMode,
): AnswerPreferences {
  return { ...answers, ...selectionFromReasoningMode(mode, localModelOf(answers)) };
}

/** Answers on the given local model, moving the tier to LOCAL with it. */
export function withLocalModel(answers: AnswerPreferences, modelId: string): AnswerPreferences {
  return answers.tier === "LOCAL"
    ? { ...answers, modelId }
    : { ...answers, tier: "LOCAL", vendor: "LLAMA_CPP", modelId };
}

/** The recap choice moved to a legacy reasoning mode; dropped when it equals the main selection. */
export function withRecapMode(answers: AnswerPreferences, mode: ReasoningMode): AnswerPreferences {
  const recap = selectionFromReasoningMode(mode, localModelOf(answers));
  const { recap: _previous, ...rest } = answers;
  const same =
    recap.tier === answers.tier &&
    recap.vendor === answers.vendor &&
    recap.modelId === answers.modelId;
  return same ? rest : { ...rest, recap };
}
