import {
  BYOK_MODEL_ID_BY_VENDOR,
  type AnswerSelection,
} from "@invisible-assistant/domain/answering";
import type { ReasoningMode } from "./reasoning-selection";

/**
 * Maps an answer selection to the legacy `ReasoningMode` the vendor ports use.
 *
 * Callers resolve the effective selection first, so the CLOUD/YUI (and any
 * unknown BYOK vendor) branch returning "local-llama" is never a live cloud call.
 */
export function toReasoningMode(selection: AnswerSelection): ReasoningMode {
  if (selection.tier === "BYOK") {
    switch (selection.vendor) {
      case "GEMINI":
        return "gemini";
      case "OPENAI":
        return "openai";
      case "ANTHROPIC":
        return "anthropic";
    }
  }
  return "local-llama";
}

/** The inverse of `toReasoningMode`; `localModelId` is used only for "local-llama". */
export function selectionFromReasoningMode(
  mode: ReasoningMode,
  localModelId: string,
): AnswerSelection {
  switch (mode) {
    case "gemini":
      return { tier: "BYOK", vendor: "GEMINI", modelId: BYOK_MODEL_ID_BY_VENDOR.GEMINI };
    case "openai":
      return { tier: "BYOK", vendor: "OPENAI", modelId: BYOK_MODEL_ID_BY_VENDOR.OPENAI };
    case "anthropic":
      return { tier: "BYOK", vendor: "ANTHROPIC", modelId: BYOK_MODEL_ID_BY_VENDOR.ANTHROPIC };
    case "local-llama":
      return { tier: "LOCAL", vendor: "LLAMA_CPP", modelId: localModelId };
  }
}
