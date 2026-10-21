import {
  BYOK_MODEL_ID_BY_VENDOR,
  type AnswerSelection,
} from "@invisible-assistant/domain/answering";
import { describe, expect, it } from "vitest";
import { selectionFromReasoningMode, toReasoningMode } from "./answering-bridge";
import {
  DEFAULT_ANTHROPIC_MODEL_ID,
  DEFAULT_GEMINI_MODEL_ID,
  DEFAULT_OPENAI_MODEL_ID,
} from "./reasoning-selection";

describe("answering bridge", () => {
  it.each([
    ["GEMINI", "gemini"],
    ["OPENAI", "openai"],
    ["ANTHROPIC", "anthropic"],
  ] as const)(
    "maps every BYOK vendor to its legacy mode and back without loss (%s)",
    (vendor, mode) => {
      const selection: AnswerSelection = {
        tier: "BYOK",
        vendor,
        modelId: BYOK_MODEL_ID_BY_VENDOR[vendor],
      };
      expect(toReasoningMode(selection)).toBe(mode);
      expect(selectionFromReasoningMode(mode, "ignored-local-id")).toEqual(selection);
    },
  );

  it("maps LOCAL to local-llama keeping the model id", () => {
    const selection: AnswerSelection = { tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "my-local" };
    expect(toReasoningMode(selection)).toBe("local-llama");
    expect(selectionFromReasoningMode("local-llama", "my-local")).toEqual(selection);
  });

  it("maps a CLOUD selection to local-llama", () => {
    expect(toReasoningMode({ tier: "CLOUD", vendor: "YUI", modelId: "x" })).toBe("local-llama");
  });

  it("the registry's BYOK model ids equal overlay-core's defaults", () => {
    expect(BYOK_MODEL_ID_BY_VENDOR.GEMINI).toBe(DEFAULT_GEMINI_MODEL_ID);
    expect(BYOK_MODEL_ID_BY_VENDOR.OPENAI).toBe(DEFAULT_OPENAI_MODEL_ID);
    expect(BYOK_MODEL_ID_BY_VENDOR.ANTHROPIC).toBe(DEFAULT_ANTHROPIC_MODEL_ID);
  });
});
