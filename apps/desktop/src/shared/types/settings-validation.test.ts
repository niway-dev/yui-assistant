import { describe, expect, it } from "vitest";
import { CURRENT_SETUP_VERSION } from "./settings";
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
