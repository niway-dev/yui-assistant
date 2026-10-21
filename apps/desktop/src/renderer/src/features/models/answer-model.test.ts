import {
  DEFAULT_ANTHROPIC_MODEL_ID,
  DEFAULT_GEMINI_MODEL_ID,
  DEFAULT_OPENAI_MODEL_ID,
} from "@invisible-assistant/overlay-core/reasoning-selection";
import { DEFAULT_LLM_MODEL_ID, LLM_CATALOG } from "@shared/types";
import { describe, expect, it } from "vitest";
import { resolveAnswerModel } from "./answer-model";

const localId = LLM_CATALOG.models[0]!.id;

describe("resolveAnswerModel", () => {
  it("names each cloud provider's default model", () => {
    expect(resolveAnswerModel({ reasoningMode: "gemini" })).toEqual({
      where: "cloud",
      provider: "gemini",
      modelId: DEFAULT_GEMINI_MODEL_ID,
    });
    expect(resolveAnswerModel({ reasoningMode: "openai" }).modelId).toBe(DEFAULT_OPENAI_MODEL_ID);
    expect(resolveAnswerModel({ reasoningMode: "anthropic" }).modelId).toBe(
      DEFAULT_ANTHROPIC_MODEL_ID,
    );
  });

  it("applies a profile override only inside its own provider", () => {
    const profile = { model: "gemini-9-pro" };
    expect(resolveAnswerModel({ reasoningMode: "gemini", profile }).modelId).toBe("gemini-9-pro");
    expect(resolveAnswerModel({ reasoningMode: "openai", profile }).modelId).toBe(
      DEFAULT_OPENAI_MODEL_ID,
    );
  });

  it("keeps a cloud default in the cloud when the profile names a local model", () => {
    expect(resolveAnswerModel({ reasoningMode: "gemini", profile: { model: localId } })).toEqual({
      where: "cloud",
      provider: "gemini",
      modelId: DEFAULT_GEMINI_MODEL_ID,
    });
  });

  it("forces this Mac for a confidential profile", () => {
    expect(
      resolveAnswerModel({
        reasoningMode: "anthropic",
        localReasoningModelId: localId,
        profile: { confidential: true },
      }),
    ).toEqual({ where: "local", modelId: localId });
  });

  it("prefers the profile's local model, then the selection, then the default", () => {
    expect(
      resolveAnswerModel({
        reasoningMode: "local-llama",
        localReasoningModelId: "not-in-catalog",
        profile: { model: localId },
      }).modelId,
    ).toBe(localId);
    expect(
      resolveAnswerModel({ reasoningMode: "local-llama", localReasoningModelId: "not-in-catalog" })
        .modelId,
    ).toBe(DEFAULT_LLM_MODEL_ID);
  });
});
