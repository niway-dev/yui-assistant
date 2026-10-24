import { describe, expect, it } from "vitest";
import {
  BYOK_MODEL_ID_BY_VENDOR,
  defaultAnswerPreferences,
  isAnswerPreferences,
  readStoredAnswerPreferences,
  type StoredPreferencesDeps,
} from "../index";

const deps: StoredPreferencesDeps = {
  defaultLocalModelId: "qwen-default",
  isLocalModelId: (id) => id === "qwen-default" || id === "llama-big",
};

const LOCAL = {
  version: 1,
  tier: "LOCAL",
  vendor: "LLAMA_CPP",
  modelId: "llama-big",
  localModelId: "llama-big",
} as const;

describe("readStoredAnswerPreferences", () => {
  it("reads a valid answers object unchanged and reports nothing", () => {
    const answers = {
      version: 1,
      tier: "BYOK",
      vendor: "OPENAI",
      modelId: "gpt-6.1-sol",
      localModelId: "llama-big",
      byokVendor: "OPENAI",
      options: { explanation: { effort: "medium" } },
      recap: { tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "llama-big" },
    };
    expect(readStoredAnswerPreferences(answers, deps)).toEqual({
      preferences: answers,
      corrected: null,
    });
  });

  it("falls back to the LOCAL default when nothing is stored, reporting nothing", () => {
    for (const stored of [undefined, null]) {
      expect(readStoredAnswerPreferences(stored, deps)).toEqual({
        preferences: defaultAnswerPreferences("qwen-default"),
        corrected: null,
      });
    }
  });

  it("a first run has no recap, so recaps follow the answers", () => {
    expect(readStoredAnswerPreferences(undefined, deps).preferences.recap).toBeUndefined();
  });

  it("treats a missing or different version as corrupt and reports it", () => {
    expect(readStoredAnswerPreferences({ ...LOCAL, version: 2 }, deps)).toEqual({
      preferences: defaultAnswerPreferences("qwen-default"),
      corrected: "answers.version:2",
    });
    expect(readStoredAnswerPreferences("gemini", deps).corrected).toBe("answers:gemini");
  });

  it("treats an unknown tier or vendor as corrupt and falls back, reporting it", () => {
    expect(readStoredAnswerPreferences({ ...LOCAL, tier: "EDGE" }, deps)).toEqual({
      preferences: defaultAnswerPreferences("qwen-default"),
      corrected: "answers.tier:EDGE",
    });
    expect(readStoredAnswerPreferences({ ...LOCAL, vendor: "OPENAI" }, deps).corrected).toBe(
      "answers.vendor:OPENAI",
    );
  });

  it("replaces a BYOK modelId that is not the vendor's model, reporting it", () => {
    const result = readStoredAnswerPreferences(
      { version: 1, tier: "BYOK", vendor: "OPENAI", modelId: "gpt-old", localModelId: "llama-big" },
      deps,
    );
    expect(result.preferences.modelId).toBe(BYOK_MODEL_ID_BY_VENDOR.OPENAI);
    expect(result.corrected).toBe("answers.modelId:gpt-old");
  });

  it("keeps the vendor Own key last ran on while answers run on this Mac", () => {
    const result = readStoredAnswerPreferences({ ...LOCAL, byokVendor: "ANTHROPIC" }, deps);
    expect(result.preferences.byokVendor).toBe("ANTHROPIC");
    expect(result.corrected).toBeNull();
  });

  it("fills byokVendor from a BYOK selection written before the field existed, unreported", () => {
    const result = readStoredAnswerPreferences(
      {
        version: 1,
        tier: "BYOK",
        vendor: "OPENAI",
        modelId: "gpt-6.1-sol",
        localModelId: "llama-big",
      },
      deps,
    );
    expect(result.preferences.byokVendor).toBe("OPENAI");
    expect(result.corrected).toBeNull();
  });

  it("a byokVendor that disagrees with a BYOK selection follows the selection, reported", () => {
    const result = readStoredAnswerPreferences(
      {
        version: 1,
        tier: "BYOK",
        vendor: "OPENAI",
        modelId: "gpt-6.1-sol",
        localModelId: "llama-big",
        byokVendor: "GEMINI",
      },
      deps,
    );
    expect(result.preferences.byokVendor).toBe("OPENAI");
    expect(result.corrected).toBe("answers.byokVendor:GEMINI");
  });

  it("drops an unknown byokVendor and reports it", () => {
    const result = readStoredAnswerPreferences({ ...LOCAL, byokVendor: "LLAMA_CPP" }, deps);
    expect(result.preferences.byokVendor).toBeUndefined();
    expect(result.corrected).toBe("answers.byokVendor:LLAMA_CPP");
  });

  it("forces a LOCAL main selection's modelId to localModelId, reporting it", () => {
    const result = readStoredAnswerPreferences({ ...LOCAL, modelId: "retired" }, deps);
    expect(result.preferences).toEqual(LOCAL);
    expect(result.corrected).toBe("answers.modelId:retired");
  });

  it("replaces a localModelId the catalog does not know with the default, reporting it", () => {
    const result = readStoredAnswerPreferences(
      {
        version: 1,
        tier: "BYOK",
        vendor: "GEMINI",
        modelId: "gemini-3.8-flash",
        localModelId: "x",
      },
      deps,
    );
    expect(result.preferences.localModelId).toBe("qwen-default");
    expect(result.corrected).toBe("answers.localModelId:x");
  });

  it("requires a localModelId: a stored shape without one reads on the default, reported", () => {
    const result = readStoredAnswerPreferences(
      { version: 1, tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "llama-big" },
      deps,
    );
    expect(result.preferences).toEqual(defaultAnswerPreferences("qwen-default"));
    expect(result.corrected).toBe("answers.localModelId:undefined");
  });

  it("keeps a stored CLOUD/YUI choice as is", () => {
    const cloud = {
      version: 1,
      tier: "CLOUD",
      vendor: "YUI",
      modelId: "yui-cloud",
      localModelId: "llama-big",
    };
    expect(readStoredAnswerPreferences(cloud, deps)).toEqual({
      preferences: cloud,
      corrected: null,
    });
  });

  it("a LOCAL recap follows localModelId instead of being dropped when its model is stale", () => {
    const result = readStoredAnswerPreferences(
      {
        version: 1,
        tier: "BYOK",
        vendor: "GEMINI",
        modelId: "gemini-3.8-flash",
        localModelId: "llama-big",
        recap: { tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "retired" },
      },
      deps,
    );
    expect(result.preferences.recap).toEqual({
      tier: "LOCAL",
      vendor: "LLAMA_CPP",
      modelId: "llama-big",
    });
    expect(result.corrected).toBe("answers.recap.modelId:retired");
  });

  it("a BYOK recap takes the vendor's model instead of being dropped when its model is stale", () => {
    const result = readStoredAnswerPreferences(
      { ...LOCAL, recap: { tier: "BYOK", vendor: "OPENAI", modelId: "gpt-old" } },
      deps,
    );
    expect(result.preferences.recap).toEqual({
      tier: "BYOK",
      vendor: "OPENAI",
      modelId: BYOK_MODEL_ID_BY_VENDOR.OPENAI,
    });
    expect(result.corrected).toBe("answers.recap.modelId:gpt-old");
  });

  it("a recap equal to the main selection is kept explicitly", () => {
    const stored = {
      ...LOCAL,
      recap: { tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "llama-big" },
    };
    expect(readStoredAnswerPreferences(stored, deps).preferences.recap).toEqual(stored.recap);
  });

  it("an unrecognisable recap is dropped and reported", () => {
    const result = readStoredAnswerPreferences({ ...LOCAL, recap: { tier: "BYOK" } }, deps);
    expect(result.preferences.recap).toBeUndefined();
    expect(result.corrected).toBe("answers.recap:object");
  });

  it("keeps valid options and drops an unknown effort", () => {
    const result = readStoredAnswerPreferences(
      { ...LOCAL, options: { shortAnswer: { effort: "low" }, explanation: { effort: "max" } } },
      deps,
    );
    expect(result.preferences.options).toEqual({ shortAnswer: { effort: "low" }, explanation: {} });
  });

  it("the guard ignores an unknown field, and the reader never copies it", () => {
    const stored = { ...LOCAL, apiKey: "sk-secret" };
    expect(isAnswerPreferences(stored)).toBe(true);
    const { preferences } = readStoredAnswerPreferences(stored, deps);
    expect(preferences).toEqual(LOCAL);
    expect(JSON.stringify(preferences)).not.toContain("sk-secret");
  });

  it("never throws on a value whose toString is not callable (a tampered file)", () => {
    const poison = JSON.parse('{"toString": 1}') as unknown;
    for (const stored of [
      { version: poison },
      { ...LOCAL, modelId: poison },
      { ...LOCAL, localModelId: poison },
      { ...LOCAL, recap: poison },
    ]) {
      const result = readStoredAnswerPreferences(stored, deps);
      expect(result.preferences.tier).toBe("LOCAL");
      expect(result.corrected).toMatch(/:object$/);
    }
  });
});
