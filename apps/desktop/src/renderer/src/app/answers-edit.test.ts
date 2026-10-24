import { describe, expect, it } from "vitest";
import { defaultAnswerPreferences } from "@shared/types";
import { withByokVendor, withLocalAnswers, withLocalModel, withRecapMode } from "./answers-edit";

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
