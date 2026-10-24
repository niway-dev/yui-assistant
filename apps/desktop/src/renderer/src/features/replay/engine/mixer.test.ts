import { describe, expect, it } from "vitest";
import { initialMixer, resolveTrackGains, withGain, withMuted, withSolo } from "./mixer";

describe("resolveTrackGains", () => {
  const both = initialMixer(["me", "them"]);

  it("plays both tracks at full gain by default", () => {
    expect(resolveTrackGains(both)).toEqual({ me: 1, them: 1 });
  });

  it("silences a muted track only", () => {
    expect(resolveTrackGains(withMuted(both, "me", true))).toEqual({ me: 0, them: 1 });
  });

  it("silences every other track on solo and keeps the soloed gain", () => {
    expect(resolveTrackGains(withSolo(withGain(both, "them", 0.4), "them"))).toEqual({
      me: 0,
      them: 0.4,
    });
  });

  it("keeps a muted track silent even when it is soloed", () => {
    expect(resolveTrackGains(withSolo(withMuted(both, "me", true), "me"))).toEqual({
      me: 0,
      them: 0,
    });
  });

  it("clamps gains into 0..1", () => {
    expect(resolveTrackGains(withGain(both, "me", 3)).me).toBe(1);
    expect(resolveTrackGains(withGain(both, "me", -1)).me).toBe(0);
  });

  it("ignores commands for a track the call did not capture", () => {
    const micOnly = initialMixer(["me"]);
    expect(withSolo(micOnly, "them")).toBe(micOnly);
    expect(withMuted(micOnly, "them", true)).toBe(micOnly);
    expect(resolveTrackGains(micOnly)).toEqual({ me: 1 });
  });
});
