import { describe, expect, it, vi } from "vitest";
import { createReasoningProvider } from "./reasoning-session";
import type { ProviderPort } from "./provider-port";

const FAKE_GEMINI_PORT: ProviderPort = {
  sendToProvider: () =>
    (async function* () {
      yield { type: "done" as const, text: "unused", finishReason: "stop" as const };
    })(),
};

const FAKE_LOCAL_PORT: ProviderPort = {
  sendToProvider: () =>
    (async function* () {
      yield { type: "done" as const, text: "unused-local", finishReason: "stop" as const };
    })(),
};

describe("reasoning-session — the confidential hard stop, wired end to end (docs/execution-plan.md Phase 8)", () => {
  it("refuses a confidential profile with no local reasoning available, and NEVER constructs either adapter", () => {
    const buildGeminiPort = vi.fn(() => FAKE_GEMINI_PORT);
    const buildLocalPort = vi.fn(() => ({
      port: FAKE_LOCAL_PORT,
      modelId: "phi-3.5-mini-instruct",
    }));

    const result = createReasoningProvider(
      { confidential: true, model: null },
      {
        localReasoningAvailable: false,
        globalReasoningMode: "gemini",
        buildGeminiPort,
        buildLocalPort,
      },
    );

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("unreachable");
    expect(result.reason).toMatch(/confidential/i);
    // The structural guarantee: not "the port was discarded" but "neither
    // adapter-construction function was ever even asked to build one."
    expect(buildGeminiPort).not.toHaveBeenCalled();
    expect(buildLocalPort).not.toHaveBeenCalled();
  });

  it("refuses every confidential profile in THIS build regardless of the global reasoning preference", () => {
    for (const globalReasoningMode of ["gemini", "local-llama"] as const) {
      const buildGeminiPort = vi.fn(() => FAKE_GEMINI_PORT);
      const buildLocalPort = vi.fn(() => null);
      const result = createReasoningProvider(
        { confidential: true },
        { localReasoningAvailable: false, globalReasoningMode, buildGeminiPort, buildLocalPort },
      );
      expect(result.ok).toBe(false);
      expect(buildGeminiPort).not.toHaveBeenCalled();
      expect(buildLocalPort).not.toHaveBeenCalled();
    }
  });

  it("allows a non-confidential profile and constructs the Gemini adapter exactly once, with the resolved model id — never touching the local builder", () => {
    const buildGeminiPort = vi.fn(() => FAKE_GEMINI_PORT);
    const buildLocalPort = vi.fn(() => null);

    const result = createReasoningProvider(
      { confidential: false, model: "gemini-2.5-pro" },
      {
        localReasoningAvailable: false,
        globalReasoningMode: "gemini",
        buildGeminiPort,
        buildLocalPort,
      },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.modelId).toBe("gemini-2.5-pro");
    expect(result.port).toBe(FAKE_GEMINI_PORT);
    expect(buildGeminiPort).toHaveBeenCalledTimes(1);
    // The token reaching the builder is the one and only thing that could
    // have unlocked this call — a real second argument, not a stub.
    expect(buildGeminiPort).toHaveBeenCalledWith(expect.anything(), "gemini-2.5-pro");
    expect(buildLocalPort).not.toHaveBeenCalled();
  });

  it("falls back to the shipped default model id when the profile has no override", () => {
    const buildGeminiPort = vi.fn(() => FAKE_GEMINI_PORT);
    const buildLocalPort = vi.fn(() => null);
    const result = createReasoningProvider(
      { confidential: false },
      {
        localReasoningAvailable: false,
        globalReasoningMode: "gemini",
        buildGeminiPort,
        buildLocalPort,
      },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.modelId).toBe("gemini-2.5-flash");
  });

  it("routes to buildLocalPort — never buildGeminiPort — when the resolved mode is local-llama, and returns its port and model id", () => {
    const buildGeminiPort = vi.fn(() => FAKE_GEMINI_PORT);
    const buildLocalPort = vi.fn(() => ({
      port: FAKE_LOCAL_PORT,
      modelId: "phi-3.5-mini-instruct",
    }));

    const result = createReasoningProvider(
      { confidential: false },
      {
        localReasoningAvailable: true,
        globalReasoningMode: "local-llama",
        buildGeminiPort,
        buildLocalPort,
      },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.reasoningMode).toBe("local-llama");
    expect(result.port).toBe(FAKE_LOCAL_PORT);
    expect(result.modelId).toBe("phi-3.5-mini-instruct");
    expect(buildLocalPort).toHaveBeenCalledWith(expect.anything());
    expect(buildGeminiPort).not.toHaveBeenCalled();
  });

  it("refuses, without inventing a reason itself, when the resolved mode is local-llama but the builder reports it genuinely cannot build one", () => {
    const buildGeminiPort = vi.fn(() => FAKE_GEMINI_PORT);
    const buildLocalPort = vi.fn(() => null);

    const result = createReasoningProvider(
      { confidential: false },
      {
        localReasoningAvailable: false,
        globalReasoningMode: "local-llama",
        buildGeminiPort,
        buildLocalPort,
      },
    );

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("unreachable");
    expect(result.reasoningMode).toBe("local-llama");
    // The refusal is real (this module still returns ok:false), but it no
    // longer hardcodes a phase name — that would go stale the moment a
    // local model is genuinely ready to run, as this same test file's next
    // case proves it now can be.
    expect(result.reason).not.toMatch(/Phase 11/);
    expect(buildLocalPort).toHaveBeenCalledWith(expect.anything());
    expect(buildGeminiPort).not.toHaveBeenCalled();
  });

  it("builds a real local port for a confidential profile once local reasoning is genuinely available — the confidential promise, actually usable", () => {
    // The honest boundary this test used to draw ("refuses today because
    // local-llama itself isn't built yet") no longer holds: the local
    // ProviderPort now exists, so once the PRIVACY gate
    // (confidential-policy.ts) lets a confidential profile through — which
    // it does exactly when localReasoningAvailable is true — this module
    // builds and returns the local port for real, never touching Gemini.
    const buildGeminiPort = vi.fn(() => FAKE_GEMINI_PORT);
    const buildLocalPort = vi.fn(() => ({
      port: FAKE_LOCAL_PORT,
      modelId: "phi-3.5-mini-instruct",
    }));

    const result = createReasoningProvider(
      { confidential: true },
      {
        localReasoningAvailable: true,
        globalReasoningMode: "gemini",
        buildGeminiPort,
        buildLocalPort,
      },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.reasoningMode).toBe("local-llama");
    expect(result.port).toBe(FAKE_LOCAL_PORT);
    expect(buildGeminiPort).not.toHaveBeenCalled();
  });
});
