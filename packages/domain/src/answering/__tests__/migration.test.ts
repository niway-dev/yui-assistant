import { describe, expect, it } from "vitest";
import {
  BYOK_MODEL_ID_BY_VENDOR,
  defaultAnswerPreferences,
  isAnswerPreferences,
  migrateAnswerPreferences,
  type MigrationDeps,
} from "../index";

const deps: MigrationDeps = {
  defaultLocalModelId: "qwen-default",
  isLocalModelId: (id) => id === "qwen-default" || id === "llama-big",
};

describe("migrateAnswerPreferences", () => {
  it("reads a valid answers object unchanged and reports no migration", () => {
    const answers = {
      version: 1,
      tier: "BYOK",
      vendor: "OPENAI",
      modelId: "gpt-6.1-sol",
      options: { explanation: { effort: "medium" } },
      recap: { tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "llama-big" },
    };
    expect(migrateAnswerPreferences({ answers }, deps)).toEqual({
      preferences: answers,
      migratedFrom: null,
    });
  });

  it("maps reasoningMode local-llama to LOCAL with the stored localReasoningModelId", () => {
    const result = migrateAnswerPreferences(
      { legacy: { reasoningMode: "local-llama", localReasoningModelId: "llama-big" } },
      deps,
    );
    expect(result).toEqual({
      preferences: { version: 1, tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "llama-big" },
      migratedFrom: "reasoningMode:local-llama",
    });
  });

  it.each([
    ["gemini", "GEMINI"],
    ["openai", "OPENAI"],
    ["anthropic", "ANTHROPIC"],
  ] as const)("maps reasoningMode %s to BYOK with the vendor's default model", (mode, vendor) => {
    const result = migrateAnswerPreferences({ legacy: { reasoningMode: mode } }, deps);
    expect(result.preferences).toEqual({
      version: 1,
      tier: "BYOK",
      vendor,
      modelId: BYOK_MODEL_ID_BY_VENDOR[vendor],
    });
    expect(result.migratedFrom).toBe(`reasoningMode:${mode}`);
  });

  it("maps recapReasoningMode into recap and omits it when it equals the main selection", () => {
    const different = migrateAnswerPreferences(
      { legacy: { reasoningMode: "local-llama", recapReasoningMode: "gemini" } },
      deps,
    );
    expect(different.preferences.recap).toEqual({
      tier: "BYOK",
      vendor: "GEMINI",
      modelId: "gemini-3.8-flash",
    });
    const same = migrateAnswerPreferences(
      { legacy: { reasoningMode: "gemini", recapReasoningMode: "gemini" } },
      deps,
    );
    expect(same.preferences).not.toHaveProperty("recap");
  });

  it("falls back to the LOCAL default when nothing is stored", () => {
    expect(migrateAnswerPreferences({}, deps)).toEqual({
      preferences: defaultAnswerPreferences("qwen-default"),
      migratedFrom: null,
    });
    expect(defaultAnswerPreferences("qwen-default")).toEqual({
      version: 1,
      tier: "LOCAL",
      vendor: "LLAMA_CPP",
      modelId: "qwen-default",
    });
  });

  it("treats an unknown vendor as corrupt and falls back, reporting it", () => {
    const result = migrateAnswerPreferences(
      { answers: { version: 1, tier: "BYOK", vendor: "DEEPSEEK", modelId: "x" } },
      deps,
    );
    expect(result).toEqual({
      preferences: defaultAnswerPreferences("qwen-default"),
      migratedFrom: "answers.vendor:DEEPSEEK",
    });
  });

  it("replaces a BYOK modelId that is not the vendor's model, reporting it", () => {
    const result = migrateAnswerPreferences(
      { answers: { version: 1, tier: "BYOK", vendor: "GEMINI", modelId: "gemini-old" } },
      deps,
    );
    expect(result).toEqual({
      preferences: { version: 1, tier: "BYOK", vendor: "GEMINI", modelId: "gemini-3.8-flash" },
      migratedFrom: "answers.modelId:gemini-old",
    });
  });

  it("replaces a LOCAL modelId the catalog does not know, reporting it", () => {
    const result = migrateAnswerPreferences(
      { answers: { version: 1, tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "gone" } },
      deps,
    );
    expect(result).toEqual({
      preferences: { version: 1, tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "qwen-default" },
      migratedFrom: "answers.modelId:gone",
    });
  });

  it("the guard ignores an unknown field, and the migration never copies it", () => {
    const withKey = {
      version: 1,
      tier: "BYOK",
      vendor: "OPENAI",
      modelId: "gpt-6.1-sol",
      apiKey: "sk-secret",
    };
    // Secrets are kept out by construction, not by the guard: unknown fields are ignored.
    expect(isAnswerPreferences(withKey)).toBe(true);
    const { preferences } = migrateAnswerPreferences({ answers: withKey }, deps);
    expect(preferences).toEqual({
      version: 1,
      tier: "BYOK",
      vendor: "OPENAI",
      modelId: "gpt-6.1-sol",
    });
    expect(JSON.stringify(preferences)).not.toContain("sk-secret");
    expect(isAnswerPreferences({ ...withKey, tier: "LOCAL" })).toBe(false);
  });

  it("treats a missing or different version as corrupt and reports it", () => {
    const result = migrateAnswerPreferences(
      { answers: { version: 2, tier: "BYOK", vendor: "GEMINI", modelId: "gemini-3.8-flash" } },
      deps,
    );
    expect(result).toEqual({
      preferences: defaultAnswerPreferences("qwen-default"),
      migratedFrom: "answers.version:2",
    });
    const missing = migrateAnswerPreferences(
      { answers: { tier: "BYOK", vendor: "GEMINI", modelId: "gemini-3.8-flash" } },
      deps,
    );
    expect(missing.migratedFrom).toBe("answers.version:undefined");
  });

  it("reports an unknown legacy reasoningMode and falls back to the default", () => {
    const result = migrateAnswerPreferences({ legacy: { reasoningMode: "deepseek" } }, deps);
    expect(result).toEqual({
      preferences: defaultAnswerPreferences("qwen-default"),
      migratedFrom: "reasoningMode:deepseek",
    });
    const recap = migrateAnswerPreferences(
      { legacy: { recapReasoningMode: "x".repeat(60) } },
      deps,
    );
    expect(recap.migratedFrom).toBe(`recapReasoningMode:${"x".repeat(40)}`);
  });
});
