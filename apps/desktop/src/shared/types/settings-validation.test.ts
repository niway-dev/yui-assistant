import { describe, expect, it } from "vitest";
import { DEFAULT_LLM_MODEL_ID, llmCatalogEntry } from "../models/llm-catalog";
import { CURRENT_SETUP_VERSION } from "./settings";
import { validateSettingsPatch } from "./settings-validation";

const BYOK_GEMINI = {
  version: 1,
  tier: "BYOK",
  vendor: "GEMINI",
  modelId: "gemini-3.8-flash",
  localModelId: DEFAULT_LLM_MODEL_ID,
} as const;

describe("validateSettingsPatch — answers", () => {
  it("accepts answers on BYOK/GEMINI/gemini-3.8-flash", () => {
    expect(validateSettingsPatch({ answers: BYOK_GEMINI })).toEqual({ answers: BYOK_GEMINI });
  });

  it("accepts a LOCAL answer on a catalog model, with a recap on another allowed selection", () => {
    const answers = {
      version: 1,
      tier: "LOCAL",
      vendor: "LLAMA_CPP",
      modelId: DEFAULT_LLM_MODEL_ID,
      localModelId: DEFAULT_LLM_MODEL_ID,
      recap: { tier: "BYOK", vendor: "OPENAI", modelId: "gpt-6.1-sol" },
    } as const;
    expect(validateSettingsPatch({ answers })).toEqual({ answers });
  });

  it("refuses answers on CLOUD/YUI", () => {
    // The tree marks the CLOUD tier `coming-soon`; the validator only yields the generic message.
    expect(() =>
      validateSettingsPatch({
        answers: {
          version: 1,
          tier: "CLOUD",
          vendor: "YUI",
          modelId: "yui-cloud",
          localModelId: DEFAULT_LLM_MODEL_ID,
        },
      }),
    ).toThrow(/Invalid value for settings field "answers"/);
  });

  it("refuses a recap on CLOUD/YUI even when the main selection is allowed", () => {
    expect(() =>
      validateSettingsPatch({
        answers: {
          ...BYOK_GEMINI,
          recap: { tier: "CLOUD", vendor: "YUI", modelId: "yui-cloud" },
        },
      }),
    ).toThrow(/Invalid value for settings field "answers"/);
  });

  it("refuses a LOCAL modelId the catalog does not know", () => {
    expect(llmCatalogEntry("not-a-real-model")).toBeNull();
    expect(() =>
      validateSettingsPatch({
        answers: {
          version: 1,
          tier: "LOCAL",
          vendor: "LLAMA_CPP",
          modelId: "not-a-real-model",
          localModelId: "not-a-real-model",
        },
      }),
    ).toThrow(/Invalid value for settings field "answers"/);
  });

  it("accepts a BYOK answer whose byokVendor matches, and a LOCAL answer that remembers one", () => {
    const byok = { ...BYOK_GEMINI, byokVendor: "GEMINI" } as const;
    expect(validateSettingsPatch({ answers: byok })).toEqual({ answers: byok });
    const local = {
      version: 1,
      tier: "LOCAL",
      vendor: "LLAMA_CPP",
      modelId: DEFAULT_LLM_MODEL_ID,
      localModelId: DEFAULT_LLM_MODEL_ID,
      byokVendor: "ANTHROPIC",
    } as const;
    expect(validateSettingsPatch({ answers: local })).toEqual({ answers: local });
  });

  it("refuses a BYOK answer whose byokVendor disagrees with its vendor", () => {
    expect(() =>
      validateSettingsPatch({ answers: { ...BYOK_GEMINI, byokVendor: "OPENAI" } }),
    ).toThrow(/Invalid value for settings field "answers"/);
  });

  it("refuses a BYOK answer whose localModelId the catalog does not know", () => {
    expect(() =>
      validateSettingsPatch({ answers: { ...BYOK_GEMINI, localModelId: "not-a-real-model" } }),
    ).toThrow(/Invalid value for settings field "answers"/);
  });

  it("refuses a LOCAL answer whose modelId differs from its localModelId", () => {
    const other = "qwen3.5-2b-instruct";
    expect(llmCatalogEntry(other)).not.toBeNull();
    expect(() =>
      validateSettingsPatch({
        answers: {
          version: 1,
          tier: "LOCAL",
          vendor: "LLAMA_CPP",
          modelId: other,
          localModelId: DEFAULT_LLM_MODEL_ID,
        },
      }),
    ).toThrow(/Invalid value for settings field "answers"/);
  });

  it("refuses a BYOK vendor paired with another vendor's model", () => {
    expect(() =>
      validateSettingsPatch({ answers: { ...BYOK_GEMINI, modelId: "gpt-6.1-sol" } }),
    ).toThrow(/Invalid value for settings field "answers"/);
  });

  it("drops reasoningMode from a patch (no longer a field)", () => {
    expect(
      validateSettingsPatch({
        reasoningMode: "gemini",
        localReasoningModelId: DEFAULT_LLM_MODEL_ID,
        recapReasoningMode: "gemini",
      }),
    ).toEqual({});
  });
});

describe("validateSettingsPatch — setupVersion", () => {
  it("accepts the current setup version, as the wizard's save sends it", () => {
    expect(
      validateSettingsPatch({ setupVersion: CURRENT_SETUP_VERSION, hasCompletedOnboarding: true }),
    ).toEqual({ setupVersion: CURRENT_SETUP_VERSION, hasCompletedOnboarding: true });
  });

  it.each([-1, 0.5, "1", CURRENT_SETUP_VERSION + 1])("throws for %s", (value) => {
    expect(() => validateSettingsPatch({ setupVersion: value })).toThrow();
  });
});

describe("validateSettingsPatch — microphoneDeviceId", () => {
  it("accepts a concrete device id and null", () => {
    expect(validateSettingsPatch({ microphoneDeviceId: "usb-mic-1" })).toEqual({
      microphoneDeviceId: "usb-mic-1",
    });
    expect(validateSettingsPatch({ microphoneDeviceId: null })).toEqual({
      microphoneDeviceId: null,
    });
  });

  it.each(["default", "communications", "", 3])("throws for %j", (value) => {
    expect(() => validateSettingsPatch({ microphoneDeviceId: value })).toThrow();
  });
});

describe("validateSettingsPatch — speakerDiarizationEnabled", () => {
  it("accepts a boolean toggle", () => {
    expect(validateSettingsPatch({ speakerDiarizationEnabled: false })).toEqual({
      speakerDiarizationEnabled: false,
    });
    expect(validateSettingsPatch({ speakerDiarizationEnabled: true })).toEqual({
      speakerDiarizationEnabled: true,
    });
  });

  it.each(["yes", 1, null])("throws for %j", (value) => {
    expect(() => validateSettingsPatch({ speakerDiarizationEnabled: value })).toThrow(
      /Invalid value for settings field "speakerDiarizationEnabled"/,
    );
  });
});

describe("validateSettingsPatch — the one-time call-audio prompts", () => {
  it("lets the renderer record that the prompt and the rail note were answered", () => {
    expect(
      validateSettingsPatch({ callAudioPromptSeen: true, callAudioFirstStartNoteSeen: false }),
    ).toEqual({ callAudioPromptSeen: true, callAudioFirstStartNoteSeen: false });
  });

  it("refuses a non-boolean flag instead of storing a truthy string as seen", () => {
    expect(() => validateSettingsPatch({ callAudioPromptSeen: "yes" })).toThrow();
    expect(() => validateSettingsPatch({ callAudioFirstStartNoteSeen: 1 })).toThrow();
  });
});
