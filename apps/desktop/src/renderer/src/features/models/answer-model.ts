import {
  resolveAnthropicModelId,
  resolveGeminiModelId,
  resolveOpenaiModelId,
  resolveReasoningMode,
} from "@invisible-assistant/overlay-core/reasoning-selection";
import {
  answeringTreeFor,
  DEFAULT_LLM_MODEL_ID,
  llmCatalogEntry,
  toReasoningMode,
  type AnswerPreferences,
  type ReasoningMode,
} from "@shared/types";

export type CloudReasoningMode = Exclude<ReasoningMode, "local-llama">;

export type AnswerModel =
  | { where: "local"; modelId: string }
  | { where: "cloud"; provider: CloudReasoningMode; modelId: string };

/**
 * The model an Ask will request first, by the same rules main resolves it
 * with (`createReasoningProvider` in overlay-core, ADR-0015 "Model
 * precedence"): the stored choice is first resolved through the answering
 * tree, so a coming-soon or disabled choice reads as this Mac exactly as main
 * runs it (ADR-0069); then only a confidential profile forces this Mac; a
 * profile's `model:` picks the model inside the mode that applies and is
 * ignored when it belongs to another provider. It is the *requested* model:
 * the provider's fallback chain (ADR-0034) can still answer with the next
 * one, which each answer row reports for itself.
 */
export function resolveAnswerModel(input: {
  answers: AnswerPreferences;
  profile?: { confidential?: boolean; model?: string } | null;
}): AnswerModel {
  const override = input.profile?.model;
  const mode = resolveReasoningMode(
    { reasoningMode: toReasoningMode(answeringTreeFor(input.answers).effective) },
    { confidential: input.profile?.confidential === true },
  );
  if (mode === "local-llama") {
    const trimmed = override?.trim();
    const selected = input.answers.localModelId;
    const modelId =
      trimmed && llmCatalogEntry(trimmed)
        ? trimmed
        : selected && llmCatalogEntry(selected)
          ? selected
          : DEFAULT_LLM_MODEL_ID;
    return { where: "local", modelId };
  }
  const modelId =
    mode === "openai"
      ? resolveOpenaiModelId(override)
      : mode === "anthropic"
        ? resolveAnthropicModelId(override)
        : resolveGeminiModelId(override);
  return { where: "cloud", provider: mode, modelId };
}
