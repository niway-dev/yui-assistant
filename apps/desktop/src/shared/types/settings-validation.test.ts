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

describe("validateSettingsPatch — telemetryEnabled", () => {
  it("accepts a valid value", () => {
    expect(validateSettingsPatch({ telemetryEnabled: true })).toEqual({ telemetryEnabled: true });
  });

  it("throws for an invalid value", () => {
    expect(() => validateSettingsPatch({ telemetryEnabled: "yes" })).toThrow();
  });
});

describe("validateSettingsPatch — deviceId", () => {
  it("silently drops a deviceId in the patch — the renderer may read it but never set it", () => {
    expect(
      validateSettingsPatch({ telemetryEnabled: true, deviceId: "attacker-controlled" }),
    ).toEqual({ telemetryEnabled: true });
  });
});
