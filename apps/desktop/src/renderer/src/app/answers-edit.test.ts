import { describe, expect, it } from "vitest";
import { defaultAnswerPreferences } from "@shared/types";
import {
  recapChoiceOf,
  withByokVendor,
  withLocalAnswers,
  withLocalModel,
  withRecapFollowingAnswers,
  withRecapMode,
} from "./answers-edit";

describe("withRecapMode", () => {
  it("stores a recap equal to the main selection explicitly", () => {
    const answers = withLocalAnswers(defaultAnswerPreferences("qwen"), "qwen");
    expect(withRecapMode(answers, "local-llama").recap).toEqual({
      tier: "LOCAL",
      vendor: "LLAMA_CPP",
      modelId: "qwen",
    });
  });

  it("stores a different recap as chosen", () => {
    const answers = withLocalAnswers(defaultAnswerPreferences("qwen"), "qwen");
    expect(withRecapMode(answers, "gemini").recap?.vendor).toBe("GEMINI");
  });
});

describe("withLocalModel", () => {
  it("moves a LOCAL recap with the local model, so it never goes stale", () => {
    const answers = withRecapMode(
      withByokVendor(defaultAnswerPreferences("qwen"), "GEMINI"),
      "local-llama",
    );
    const next = withLocalModel(answers, "llama-big");
    expect(next.tier).toBe("BYOK");
    expect(next.localModelId).toBe("llama-big");
    expect(next.recap).toEqual({ tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "llama-big" });
  });

  it("leaves a cloud recap alone", () => {
    const answers = withRecapMode(defaultAnswerPreferences("qwen"), "gemini");
    expect(withLocalModel(answers, "llama-big").recap?.vendor).toBe("GEMINI");
  });
});

describe("withByokVendor", () => {
  it("remembers the vendor, and a move to This Mac keeps it", () => {
    const byok = withByokVendor(defaultAnswerPreferences("qwen"), "ANTHROPIC");
    expect(byok).toMatchObject({ tier: "BYOK", vendor: "ANTHROPIC", byokVendor: "ANTHROPIC" });
    const local = withLocalAnswers(byok, "qwen");
    expect(local).toMatchObject({ tier: "LOCAL", vendor: "LLAMA_CPP", byokVendor: "ANTHROPIC" });
  });
});

describe("recap choice", () => {
  it("an absent recap follows the answers; a LOCAL one is 'On this Mac'", () => {
    const byok = withByokVendor(defaultAnswerPreferences("qwen"), "GEMINI");
    expect(recapChoiceOf(byok)).toBe("same");
    expect(recapChoiceOf(withRecapMode(byok, "local-llama"))).toBe("local");
  });

  it("a stored recap equal to the answers reads as 'same'; a different cloud one fits neither", () => {
    const byok = withByokVendor(defaultAnswerPreferences("qwen"), "GEMINI");
    expect(recapChoiceOf(withRecapMode(byok, "gemini"))).toBe("same");
    expect(recapChoiceOf(withRecapMode(byok, "openai"))).toBeNull();
  });

  it("following the answers drops the stored recap and nothing else", () => {
    const byok = withRecapMode(
      withByokVendor(defaultAnswerPreferences("qwen"), "GEMINI"),
      "openai",
    );
    const next = withRecapFollowingAnswers(byok);
    expect("recap" in next).toBe(false);
    expect(next).toMatchObject({ tier: "BYOK", vendor: "GEMINI", byokVendor: "GEMINI" });
  });
});
