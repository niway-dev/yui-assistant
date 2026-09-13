import { describe, expect, it } from "vitest";
import { validateSettingsPatch } from "./settings-validation";

describe("validateSettingsPatch — recapReasoningMode", () => {
  it("accepts a valid reasoning mode", () => {
    expect(validateSettingsPatch({ recapReasoningMode: "local-llama" })).toEqual({
      recapReasoningMode: "local-llama",
    });
  });

  it("throws for an invalid value", () => {
    expect(() => validateSettingsPatch({ recapReasoningMode: "cloud" })).toThrow();
  });
});
