import {
  DEFAULT_ANTHROPIC_MODEL_ID,
  DEFAULT_GEMINI_MODEL_ID,
  DEFAULT_OPENAI_MODEL_ID,
} from "@invisible-assistant/overlay-core/reasoning-selection";
import {
  DEFAULT_LLM_MODEL_ID,
  LLM_CATALOG,
  selectionFromReasoningMode,
  type AnswerPreferences,
  type ReasoningMode,
} from "@shared/types";
import { describe, expect, it } from "vitest";
import { resolveAnswerModel } from "./answer-model";

const localId = LLM_CATALOG.models[0]!.id;

/** Answer preferences for a legacy mode: BYOK for a cloud one, LOCAL on the given catalog id for `local-llama`. */
function answersFor(mode: ReasoningMode, localModelId: string = localId): AnswerPreferences {
  return { version: 1, ...selectionFromReasoningMode(mode, localModelId), localModelId };
}

describe("resolveAnswerModel", () => {
  it("names each cloud provider's default model", () => {
    expect(resolveAnswerModel({ answers: answersFor("gemini") })).toEqual({
      where: "cloud",
      provider: "gemini",
      modelId: DEFAULT_GEMINI_MODEL_ID,
    });
    expect(resolveAnswerModel({ answers: answersFor("openai") }).modelId).toBe(
      DEFAULT_OPENAI_MODEL_ID,
    );
    expect(resolveAnswerModel({ answers: answersFor("anthropic") }).modelId).toBe(
      DEFAULT_ANTHROPIC_MODEL_ID,
    );
  });

  it("applies a profile override only inside its own provider", () => {
    const profile = { model: "gemini-9-pro" };
    expect(resolveAnswerModel({ answers: answersFor("gemini"), profile }).modelId).toBe(
      "gemini-9-pro",
    );
    expect(resolveAnswerModel({ answers: answersFor("openai"), profile }).modelId).toBe(
      DEFAULT_OPENAI_MODEL_ID,
    );
  });

  it("keeps a cloud default in the cloud when the profile names a local model", () => {
    expect(
      resolveAnswerModel({ answers: answersFor("gemini"), profile: { model: localId } }),
    ).toEqual({
      where: "cloud",
      provider: "gemini",
      modelId: DEFAULT_GEMINI_MODEL_ID,
    });
  });

  it("reads a stored coming-soon choice as this Mac, the way main runs it", () => {
    const cloud: AnswerPreferences = {
      version: 1,
      tier: "CLOUD",
      vendor: "YUI",
      modelId: "yui-cloud",
      localModelId: localId,
    };
    expect(resolveAnswerModel({ answers: cloud })).toEqual({ where: "local", modelId: localId });
  });

  it("forces this Mac for a confidential profile", () => {
    expect(
      resolveAnswerModel({
        answers: answersFor("anthropic"),
        profile: { confidential: true },
      }),
    ).toEqual({ where: "local", modelId: localId });
  });

  it("prefers the profile's local model, then the selection, then the default", () => {
    expect(
      resolveAnswerModel({
        answers: answersFor("local-llama", "not-in-catalog"),
        profile: { model: localId },
      }).modelId,
    ).toBe(localId);
    expect(
      resolveAnswerModel({ answers: answersFor("local-llama", "not-in-catalog") }).modelId,
    ).toBe(DEFAULT_LLM_MODEL_ID);
  });
});
