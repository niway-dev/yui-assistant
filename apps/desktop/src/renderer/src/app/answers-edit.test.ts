import { describe, expect, it } from "vitest";
import { defaultAnswerPreferences } from "@shared/types";
import { withLocalAnswers, withRecapMode } from "./answers-edit";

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
