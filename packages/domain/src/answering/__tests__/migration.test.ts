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
      localModelId: "llama-big",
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
      preferences: {
        version: 1,
        tier: "LOCAL",
        vendor: "LLAMA_CPP",
        modelId: "llama-big",
        localModelId: "llama-big",
        recap: { tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "llama-big" },
      },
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
      localModelId: "qwen-default",
      // The legacy recap default was local: a cloud main selection must not
      // start spending cloud tokens on recaps because of an upgrade.
      recap: { tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "qwen-default" },
    });
    expect(result.migratedFrom).toBe(`reasoningMode:${mode}`);
  });

  it("a legacy file whose recapReasoningMode is unreadable gets the explicit local recap, reported", () => {
    const result = migrateAnswerPreferences(
      { legacy: { reasoningMode: "gemini", recapReasoningMode: "deepseek" } },
      deps,
    );
    expect(result.preferences.recap).toEqual({
      tier: "LOCAL",
      vendor: "LLAMA_CPP",
      modelId: "qwen-default",
    });
    expect(result.migratedFrom).toBe("reasoningMode:gemini");
  });

  it("a first run (neither legacy field) has no recap, so recaps follow the answers", () => {
    expect(migrateAnswerPreferences({ legacy: {} }, deps).preferences.recap).toBeUndefined();
  });

  it("a LOCAL recap follows localModelId instead of being dropped when its model is stale", () => {
    const result = migrateAnswerPreferences(
      {
        answers: {
          version: 1,
          tier: "BYOK",
          vendor: "GEMINI",
          modelId: "gemini-3.8-flash",
          localModelId: "llama-big",
          recap: { tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "retired" },
        },
      },
      deps,
    );
    expect(result.preferences.recap).toEqual({
      tier: "LOCAL",
      vendor: "LLAMA_CPP",
      modelId: "llama-big",
    });
    expect(result.migratedFrom).toBe("answers.recap.modelId:retired");
  });

  it("a BYOK recap takes the vendor's model instead of being dropped when its model is stale", () => {
    const result = migrateAnswerPreferences(
      {
        answers: {
          version: 1,
          tier: "LOCAL",
          vendor: "LLAMA_CPP",
          modelId: "llama-big",
          localModelId: "llama-big",
          recap: { tier: "BYOK", vendor: "OPENAI", modelId: "gpt-old" },
        },
      },
      deps,
    );
    expect(result.preferences.recap).toEqual({
      tier: "BYOK",
      vendor: "OPENAI",
      modelId: BYOK_MODEL_ID_BY_VENDOR.OPENAI,
    });
    expect(result.migratedFrom).toBe("answers.recap.modelId:gpt-old");
  });

  it("an unrecognisable recap is dropped and reported", () => {
    const result = migrateAnswerPreferences(
      {
        answers: {
          version: 1,
          tier: "LOCAL",
          vendor: "LLAMA_CPP",
          modelId: "llama-big",
          localModelId: "llama-big",
          recap: { tier: "BYOK" },
        },
      },
      deps,
    );
    expect(result.preferences.recap).toBeUndefined();
    expect(result.migratedFrom).toBe("answers.recap:object");
  });

  it("never throws on a value whose toString is not callable (a tampered file)", () => {
    const poison = JSON.parse('{"toString": 1}') as unknown;
    for (const input of [
      { answers: { version: poison } },
      { answers: { version: 1, tier: "LOCAL", vendor: "LLAMA_CPP", modelId: poison } },
      { legacy: { reasoningMode: poison } },
      { legacy: { recapReasoningMode: poison } },
    ]) {
      const result = migrateAnswerPreferences(input, deps);
      expect(result.preferences.tier).toBe("LOCAL");
      expect(result.migratedFrom).toMatch(/:object$/);
    }
  });

  it("maps recapReasoningMode into recap and keeps it explicit when it equals the main selection", () => {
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
    expect(same.preferences.recap).toEqual({
      tier: "BYOK",
      vendor: "GEMINI",
      modelId: "gemini-3.8-flash",
    });
  });

  it("keeps an explicit local recap for a legacy local-llama file", () => {
    const result = migrateAnswerPreferences(
      {
        legacy: {
          reasoningMode: "local-llama",
          recapReasoningMode: "local-llama",
          localReasoningModelId: "llama-big",
        },
      },
      deps,
    );
    expect(result.preferences.recap).toEqual({
      tier: "LOCAL",
      vendor: "LLAMA_CPP",
      modelId: "llama-big",
    });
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
      localModelId: "qwen-default",
    });
  });

  it("treats an unknown vendor as corrupt and falls back, reporting it", () => {
    const result = migrateAnswerPreferences(
      {
        answers: {
          version: 1,
          tier: "BYOK",
          vendor: "DEEPSEEK",
          modelId: "x",
          localModelId: "llama-big",
        },
      },
      deps,
    );
    expect(result).toEqual({
      preferences: defaultAnswerPreferences("qwen-default"),
      migratedFrom: "answers.vendor:DEEPSEEK",
    });
  });

  it("replaces a BYOK modelId that is not the vendor's model, reporting it", () => {
    const result = migrateAnswerPreferences(
      {
        answers: {
          version: 1,
          tier: "BYOK",
          vendor: "GEMINI",
          modelId: "gemini-old",
          localModelId: "llama-big",
        },
      },
      deps,
    );
    expect(result).toEqual({
      preferences: {
        version: 1,
        tier: "BYOK",
        vendor: "GEMINI",
        modelId: "gemini-3.8-flash",
        localModelId: "llama-big",
      },
      migratedFrom: "answers.modelId:gemini-old",
    });
  });

  it("replaces a LOCAL modelId the catalog does not know, reporting it", () => {
    const result = migrateAnswerPreferences(
      {
        answers: {
          version: 1,
          tier: "LOCAL",
          vendor: "LLAMA_CPP",
          modelId: "gone",
          localModelId: "gone",
        },
      },
      deps,
    );
    expect(result).toEqual({
      preferences: {
        version: 1,
        tier: "LOCAL",
        vendor: "LLAMA_CPP",
        modelId: "qwen-default",
        localModelId: "qwen-default",
      },
      migratedFrom: "answers.modelId:gone",
    });
  });

  it("replaces a stored localModelId the catalog does not know, reporting it", () => {
    const result = migrateAnswerPreferences(
      {
        answers: {
          version: 1,
          tier: "BYOK",
          vendor: "GEMINI",
          modelId: "gemini-3.8-flash",
          localModelId: "gone",
        },
      },
      deps,
    );
    expect(result.preferences.localModelId).toBe("qwen-default");
    expect(result.migratedFrom).toBe("answers.localModelId:gone");
  });

  it("forces a LOCAL main selection's modelId to the stored localModelId, reporting it", () => {
    const result = migrateAnswerPreferences(
      {
        answers: {
          version: 1,
          tier: "LOCAL",
          vendor: "LLAMA_CPP",
          modelId: "qwen-default",
          localModelId: "llama-big",
        },
      },
      deps,
    );
    expect(result.preferences).toMatchObject({ modelId: "llama-big", localModelId: "llama-big" });
    expect(result.migratedFrom).toBe("answers.modelId:qwen-default");
  });

  it("fills a missing localModelId (answers stored before it existed) from a LOCAL modelId", () => {
    const result = migrateAnswerPreferences(
      {
        answers: { version: 1, tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "llama-big" },
      },
      deps,
    );
    expect(result.preferences).toMatchObject({ modelId: "llama-big", localModelId: "llama-big" });
  });

  it("keeps the legacy localReasoningModelId whatever the legacy mode was", () => {
    const result = migrateAnswerPreferences(
      {
        legacy: {
          reasoningMode: "gemini",
          recapReasoningMode: "gemini",
          localReasoningModelId: "llama-big",
        },
      },
      deps,
    );
    expect(result.preferences).toEqual({
      version: 1,
      tier: "BYOK",
      vendor: "GEMINI",
      modelId: "gemini-3.8-flash",
      localModelId: "llama-big",
      recap: { tier: "BYOK", vendor: "GEMINI", modelId: "gemini-3.8-flash" },
    });
  });

  it("the guard ignores an unknown field, and the migration never copies it", () => {
    const withKey = {
      version: 1,
      tier: "BYOK",
      vendor: "OPENAI",
      modelId: "gpt-6.1-sol",
      localModelId: "qwen-default",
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
      localModelId: "qwen-default",
    });
    expect(JSON.stringify(preferences)).not.toContain("sk-secret");
    expect(isAnswerPreferences({ ...withKey, tier: "LOCAL" })).toBe(false);
  });

  it("the guard requires a non-empty localModelId", () => {
    const base = {
      version: 1,
      tier: "BYOK",
      vendor: "GEMINI",
      modelId: "gemini-3.8-flash",
    };
    expect(isAnswerPreferences({ ...base, localModelId: "llama-big" })).toBe(true);
    expect(isAnswerPreferences(base)).toBe(false);
    expect(isAnswerPreferences({ ...base, localModelId: "" })).toBe(false);
  });

  it("treats a missing or different version as corrupt and reports it", () => {
    const result = migrateAnswerPreferences(
      {
        answers: {
          version: 2,
          tier: "BYOK",
          vendor: "GEMINI",
          modelId: "gemini-3.8-flash",
          localModelId: "qwen-default",
        },
      },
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
      preferences: {
        ...defaultAnswerPreferences("qwen-default"),
        recap: { tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "qwen-default" },
      },
      migratedFrom: "reasoningMode:deepseek",
    });
    const recap = migrateAnswerPreferences(
      { legacy: { recapReasoningMode: "x".repeat(60) } },
      deps,
    );
    expect(recap.migratedFrom).toBe(`recapReasoningMode:${"x".repeat(40)}`);
  });
});
