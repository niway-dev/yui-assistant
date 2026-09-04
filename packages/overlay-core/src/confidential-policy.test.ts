import { describe, expect, it } from "vitest";
import { resolveReasoningAccess } from "./confidential-policy";

describe("confidential-policy (N6 / D13 — the confidential hard stop)", () => {
  it("refuses a confidential profile when no local reasoning is available (this build, always, today)", () => {
    const result = resolveReasoningAccess({ confidential: true, localReasoningAvailable: false });

    expect(result.allowed).toBe(false);
    if (result.allowed) throw new Error("unreachable");
    expect(result.reason).toMatch(/confidential/i);
    expect(result.reason).toMatch(/nothing.*sent/i);
  });

  it("allows a non-confidential profile even when local reasoning is unavailable", () => {
    const result = resolveReasoningAccess({ confidential: false, localReasoningAvailable: false });

    expect(result.allowed).toBe(true);
    if (!result.allowed) throw new Error("unreachable");
    expect(result.token).toBeDefined();
  });

  it("allows a confidential profile once local reasoning genuinely becomes available (Phase 11's future case)", () => {
    const result = resolveReasoningAccess({ confidential: true, localReasoningAvailable: true });

    expect(result.allowed).toBe(true);
    if (!result.allowed) throw new Error("unreachable");
    expect(result.token.confidential).toBe(true);
  });

  it("allows a non-confidential profile when local reasoning is available too", () => {
    const result = resolveReasoningAccess({ confidential: false, localReasoningAvailable: true });
    expect(result.allowed).toBe(true);
  });

  it("the token carries which decision produced it, for the adapter's own logging", () => {
    const result = resolveReasoningAccess({ confidential: false, localReasoningAvailable: false });
    if (!result.allowed) throw new Error("unreachable");
    expect(result.token.confidential).toBe(false);
  });
});
