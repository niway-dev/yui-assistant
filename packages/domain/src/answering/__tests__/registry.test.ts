import { describe, expect, it } from "vitest";
import {
  ANSWER_MODEL_INFO,
  ANSWER_TIER_INFO,
  ANSWER_VENDOR_INFO,
  BYOK_MODEL_ID_BY_VENDOR,
  isAnswerTier,
  isAnswerVendor,
} from "../index";

describe("answering registry", () => {
  it("every tier lists only vendors the registry knows, and every vendor points back at its tier", () => {
    for (const [tier, info] of Object.entries(ANSWER_TIER_INFO)) {
      for (const vendor of info.vendors) {
        expect(ANSWER_VENDOR_INFO[vendor]).toBeDefined();
        expect(ANSWER_VENDOR_INFO[vendor].tier).toBe(tier);
      }
    }
    for (const [vendor, info] of Object.entries(ANSWER_VENDOR_INFO)) {
      expect(ANSWER_TIER_INFO[info.tier].vendors).toContain(vendor);
    }
  });

  it("tier order is 0,1,2 with CLOUD first and BYOK last", () => {
    const sorted = Object.entries(ANSWER_TIER_INFO)
      .sort(([, a], [, b]) => a.order - b.order)
      .map(([tier, info]) => [tier, info.order]);
    expect(sorted).toEqual([
      ["CLOUD", 0],
      ["LOCAL", 1],
      ["BYOK", 2],
    ]);
  });

  it("CLOUD and YUI are coming-soon with a message; LOCAL, BYOK and their vendors are available", () => {
    expect(ANSWER_TIER_INFO.CLOUD.status).toBe("coming-soon");
    expect(ANSWER_TIER_INFO.CLOUD.messageKey).toBe("answering.cloudComingSoon");
    expect(ANSWER_VENDOR_INFO.YUI.status).toBe("coming-soon");
    expect(ANSWER_VENDOR_INFO.YUI.messageKey).toBe("answering.cloudComingSoon");
    expect(ANSWER_TIER_INFO.LOCAL.status).toBe("available");
    expect(ANSWER_TIER_INFO.BYOK.status).toBe("available");
    for (const vendor of ["LLAMA_CPP", "GEMINI", "OPENAI", "ANTHROPIC"] as const) {
      expect(ANSWER_VENDOR_INFO[vendor].status).toBe("available");
    }
  });

  it("every BYOK vendor has exactly one model, present in ANSWER_MODEL_INFO, with an effort option of low/medium/high", () => {
    for (const vendor of ["GEMINI", "OPENAI", "ANTHROPIC"] as const) {
      const models = ANSWER_VENDOR_INFO[vendor].models;
      expect(models).toEqual([BYOK_MODEL_ID_BY_VENDOR[vendor]]);
      const model = ANSWER_MODEL_INFO[BYOK_MODEL_ID_BY_VENDOR[vendor]];
      expect(model).toBeDefined();
      expect(model?.vendor).toBe(vendor);
      expect(model?.options).toEqual([{ id: "effort", choices: ["low", "medium", "high"] }]);
    }
    expect(BYOK_MODEL_ID_BY_VENDOR).toEqual({
      GEMINI: "gemini-3.8-flash",
      OPENAI: "gpt-6.1-sol",
      ANTHROPIC: "claude-sonnet-5-5",
    });
  });

  it("YUI has no models and LLAMA_CPP's models come from the catalog", () => {
    expect(ANSWER_VENDOR_INFO.YUI.models).toEqual([]);
    expect(ANSWER_VENDOR_INFO.LLAMA_CPP.models).toBe("catalog");
  });

  it("guards accept registry values and reject strings that only look like them", () => {
    expect(isAnswerTier("CLOUD")).toBe(true);
    expect(isAnswerTier("cloud")).toBe(false);
    expect(isAnswerTier(undefined)).toBe(false);
    expect(isAnswerVendor("LLAMA_CPP")).toBe(true);
    expect(isAnswerVendor("llamaCpp")).toBe(false);
  });
});
