import { describe, expect, it } from "vitest";
import { resolveSaveCallAudio } from "./call-audio";

describe("resolveSaveCallAudio", () => {
  it("Never wins over an always-on global switch, so a sensitive profile never records", () => {
    expect(resolveSaveCallAudio(true, "never")).toBe(false);
  });

  it("Always wins over an off global switch, so a profile can opt in alone", () => {
    expect(resolveSaveCallAudio(false, "always")).toBe(true);
  });

  it("follows the global switch for 'default' and for a profile that never chose", () => {
    expect(resolveSaveCallAudio(true, "default")).toBe(true);
    expect(resolveSaveCallAudio(false, "default")).toBe(false);
    expect(resolveSaveCallAudio(true, undefined)).toBe(true);
    expect(resolveSaveCallAudio(false, undefined)).toBe(false);
  });
});
