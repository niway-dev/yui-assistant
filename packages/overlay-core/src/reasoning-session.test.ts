import { describe, expect, it, vi } from "vitest";
import { createReasoningProvider } from "./reasoning-session";
import type { ProviderPort } from "./provider-port";

const FAKE_PORT: ProviderPort = {
  sendToProvider: () =>
    (async function* () {
      yield { type: "done" as const, text: "unused", finishReason: "stop" as const };
    })(),
};

describe("reasoning-session — the confidential hard stop, wired end to end (docs/execution-plan.md Phase 8)", () => {
  it("refuses a confidential profile with no local reasoning available, and NEVER constructs the adapter", () => {
    const buildGeminiPort = vi.fn(() => FAKE_PORT);

    const result = createReasoningProvider(
      { confidential: true, model: null },
      { localReasoningAvailable: false, globalReasoningMode: "gemini", buildGeminiPort },
    );

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("unreachable");
    expect(result.reason).toMatch(/confidential/i);
    // The structural guarantee: not "the port was discarded" but "the
    // network-capable adapter was never even asked to be built."
    expect(buildGeminiPort).not.toHaveBeenCalled();
  });

  it("refuses every confidential profile in THIS build regardless of the global reasoning preference", () => {
    for (const globalReasoningMode of ["gemini", "local-llama"] as const) {
      const buildGeminiPort = vi.fn(() => FAKE_PORT);
      const result = createReasoningProvider(
        { confidential: true },
        { localReasoningAvailable: false, globalReasoningMode, buildGeminiPort },
      );
      expect(result.ok).toBe(false);
      expect(buildGeminiPort).not.toHaveBeenCalled();
    }
  });

  it("allows a non-confidential profile and constructs the adapter exactly once, with the resolved model id", () => {
    const buildGeminiPort = vi.fn(() => FAKE_PORT);

    const result = createReasoningProvider(
      { confidential: false, model: "gemini-2.5-pro" },
      { localReasoningAvailable: false, globalReasoningMode: "gemini", buildGeminiPort },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.modelId).toBe("gemini-2.5-pro");
    expect(result.port).toBe(FAKE_PORT);
    expect(buildGeminiPort).toHaveBeenCalledTimes(1);
    // The token reaching the builder is the one and only thing that could
    // have unlocked this call — a real second argument, not a stub.
    expect(buildGeminiPort).toHaveBeenCalledWith(expect.anything(), "gemini-2.5-pro");
  });

  it("falls back to the shipped default model id when the profile has no override", () => {
    const buildGeminiPort = vi.fn(() => FAKE_PORT);
    const result = createReasoningProvider(
      { confidential: false },
      { localReasoningAvailable: false, globalReasoningMode: "gemini", buildGeminiPort },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.modelId).toBe("gemini-2.5-flash");
  });

  it("refuses (without constructing anything) when the global preference resolves to local-llama for a non-confidential profile, since Phase 11 does not exist yet", () => {
    const buildGeminiPort = vi.fn(() => FAKE_PORT);
    const result = createReasoningProvider(
      { confidential: false },
      { localReasoningAvailable: false, globalReasoningMode: "local-llama", buildGeminiPort },
    );
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("unreachable");
    expect(result.reason).toMatch(/Phase 11/);
    expect(buildGeminiPort).not.toHaveBeenCalled();
  });

  it("would allow a confidential profile once local reasoning is genuinely available (Phase 11's future case) — but still refuses today because local-llama itself isn't built yet", () => {
    // This is the honest boundary: the PRIVACY gate (confidential-policy.ts)
    // would let this through once localReasoningAvailable is true, but the
    // MODE still resolves to local-llama, which this phase does not
    // implement — so the net result is still a refusal, for a different,
    // non-privacy reason. Distinguishing the two matters for what the UI
    // should eventually say.
    const buildGeminiPort = vi.fn(() => FAKE_PORT);
    const result = createReasoningProvider(
      { confidential: true },
      { localReasoningAvailable: true, globalReasoningMode: "gemini", buildGeminiPort },
    );
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("unreachable");
    expect(result.reason).toMatch(/Phase 11/);
    expect(result.reason).not.toMatch(/confidential/i);
    expect(buildGeminiPort).not.toHaveBeenCalled();
  });
});
