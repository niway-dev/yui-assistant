import { describe, expect, it, vi } from "vitest";
import { createReasoningProvider } from "./reasoning-session";
import type { ProviderPort } from "./provider-port";

const FAKE_GEMINI_PORT: ProviderPort = {
  sendToProvider: () =>
    (async function* () {
      yield {
        type: "done" as const,
        model: "test-model",
        text: "unused",
        finishReason: "stop" as const,
      };
    })(),
};

const FAKE_LOCAL_PORT: ProviderPort = {
  sendToProvider: () =>
    (async function* () {
      yield {
        type: "done" as const,
        model: "test-model",
        text: "unused-local",
        finishReason: "stop" as const,
      };
    })(),
};

describe("reasoning-session — the confidential hard stop, wired end to end (docs/execution-plan.md Phase 8)", () => {
  it("refuses a confidential profile with no local reasoning available, and NEVER constructs either adapter", () => {
    const buildGeminiPort = vi.fn(() => FAKE_GEMINI_PORT);
    const buildLocalPort = vi.fn(
      () => ({ ok: true, port: FAKE_LOCAL_PORT, modelId: "phi-3.5-mini-instruct" }) as const,
    );

    const result = createReasoningProvider(
      { confidential: true, model: null },
      {
        localReasoningAvailable: false,
        globalReasoningMode: "gemini",
        buildGeminiPort,
        buildOpenaiPort: vi.fn(),
        buildAnthropicPort: vi.fn(),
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
    for (const globalReasoningMode of ["gemini", "openai", "anthropic", "local-llama"] as const) {
      const buildGeminiPort = vi.fn(() => FAKE_GEMINI_PORT);
      const buildAnthropicPort = vi.fn(() => FAKE_GEMINI_PORT);
      const buildLocalPort = vi.fn(() => ({ ok: false, reason: "unused" }) as const);
      const result = createReasoningProvider(
        { confidential: true },
        {
          localReasoningAvailable: false,
          globalReasoningMode,
          buildGeminiPort,
          buildOpenaiPort: vi.fn(),
          buildAnthropicPort,
          buildLocalPort,
        },
      );
      expect(result.ok).toBe(false);
      expect(buildGeminiPort).not.toHaveBeenCalled();
      expect(buildAnthropicPort).not.toHaveBeenCalled();
      expect(buildLocalPort).not.toHaveBeenCalled();
    }
  });

  it("allows a non-confidential profile and constructs the Gemini adapter exactly once, with the resolved model id — never touching the local builder", () => {
    const buildGeminiPort = vi.fn(() => FAKE_GEMINI_PORT);
    const buildLocalPort = vi.fn(() => ({ ok: false, reason: "unused" }) as const);

    const result = createReasoningProvider(
      { confidential: false, model: "gemini-2.5-pro" },
      {
        localReasoningAvailable: false,
        globalReasoningMode: "gemini",
        buildGeminiPort,
        buildOpenaiPort: vi.fn(),
        buildAnthropicPort: vi.fn(),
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
    const buildLocalPort = vi.fn(() => ({ ok: false, reason: "unused" }) as const);
    const result = createReasoningProvider(
      { confidential: false },
      {
        localReasoningAvailable: false,
        globalReasoningMode: "gemini",
        buildGeminiPort,
        buildOpenaiPort: vi.fn(),
        buildAnthropicPort: vi.fn(),
        buildLocalPort,
      },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.modelId).toBe("gemini-3.8-flash");
  });

  it("routes to buildLocalPort — never buildGeminiPort — when the resolved mode is local-llama, and returns its port and model id", () => {
    const buildGeminiPort = vi.fn(() => FAKE_GEMINI_PORT);
    const buildLocalPort = vi.fn(
      () => ({ ok: true, port: FAKE_LOCAL_PORT, modelId: "phi-3.5-mini-instruct" }) as const,
    );

    const result = createReasoningProvider(
      { confidential: false },
      {
        localReasoningAvailable: true,
        globalReasoningMode: "local-llama",
        buildGeminiPort,
        buildOpenaiPort: vi.fn(),
        buildAnthropicPort: vi.fn(),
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

  it("refuses with the builder's own reason, verbatim, when the resolved mode is local-llama but a port genuinely cannot be built", () => {
    const buildGeminiPort = vi.fn(() => FAKE_GEMINI_PORT);
    const SPECIFIC_REASON = "No local model has been downloaded yet — download one in Settings.";
    const buildLocalPort = vi.fn(() => ({ ok: false, reason: SPECIFIC_REASON }) as const);

    const result = createReasoningProvider(
      { confidential: false },
      {
        localReasoningAvailable: false,
        globalReasoningMode: "local-llama",
        buildGeminiPort,
        buildOpenaiPort: vi.fn(),
        buildAnthropicPort: vi.fn(),
        buildLocalPort,
      },
    );

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("unreachable");
    expect(result.reasoningMode).toBe("local-llama");
    // This module does not invent, rephrase or supplement the reason — it
    // is passed through exactly as the builder supplied it, because only
    // `apps/desktop` (which owns the environment) can justify the wording.
    expect(result.reason).toBe(SPECIFIC_REASON);
    expect(buildLocalPort).toHaveBeenCalledWith(expect.anything());
    expect(buildGeminiPort).not.toHaveBeenCalled();
  });

  it("keeps a privacy refusal and an environment refusal distinguishable, rather than relying on either one's specific wording", () => {
    // The two refusal sites (:96 privacy, :109 absence) must stay tellable
    // apart in what they mean, not just in code path — a user needs to know
    // "your privacy rule stopped this, nothing was sent" from "the local
    // engine just isn't ready". Only the privacy string is this module's
    // own; the absence string is deliberately an arbitrary caller-supplied
    // value, so a passing assertion here cannot be satisfied by accident.
    const buildGeminiPort = vi.fn(() => FAKE_GEMINI_PORT);

    const privacyRefusal = createReasoningProvider(
      { confidential: true },
      {
        localReasoningAvailable: false,
        globalReasoningMode: "gemini",
        buildGeminiPort,
        buildOpenaiPort: vi.fn(),
        buildAnthropicPort: vi.fn(),
        buildLocalPort: vi.fn(() => ({ ok: false, reason: "unused, never reached" }) as const),
      },
    );
    expect(privacyRefusal.ok).toBe(false);
    if (privacyRefusal.ok) throw new Error("unreachable");
    expect(privacyRefusal.reason).toMatch(/confidential/i);

    const environmentRefusal = createReasoningProvider(
      { confidential: false },
      {
        localReasoningAvailable: false,
        globalReasoningMode: "local-llama",
        buildGeminiPort,
        buildOpenaiPort: vi.fn(),
        buildAnthropicPort: vi.fn(),
        buildLocalPort: vi.fn(
          () => ({ ok: false, reason: "an arbitrary environment-specific sentence" }) as const,
        ),
      },
    );
    expect(environmentRefusal.ok).toBe(false);
    if (environmentRefusal.ok) throw new Error("unreachable");
    expect(environmentRefusal.reason).not.toMatch(/confidential/i);
    expect(environmentRefusal.reason).toBe("an arbitrary environment-specific sentence");

    expect(privacyRefusal.reason).not.toBe(environmentRefusal.reason);
  });

  it("builds a real local port for a confidential profile once local reasoning is genuinely available — the confidential promise, actually usable", () => {
    // The honest boundary this test used to draw ("refuses today because
    // local-llama itself isn't built yet") no longer holds: the local
    // ProviderPort now exists, so once the PRIVACY gate
    // (confidential-policy.ts) lets a confidential profile through — which
    // it does exactly when localReasoningAvailable is true — this module
    // builds and returns the local port for real, never touching Gemini.
    const buildGeminiPort = vi.fn(() => FAKE_GEMINI_PORT);
    const buildLocalPort = vi.fn(
      () => ({ ok: true, port: FAKE_LOCAL_PORT, modelId: "phi-3.5-mini-instruct" }) as const,
    );

    const result = createReasoningProvider(
      { confidential: true },
      {
        localReasoningAvailable: true,
        globalReasoningMode: "gemini",
        buildGeminiPort,
        buildOpenaiPort: vi.fn(),
        buildAnthropicPort: vi.fn(),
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
});

describe("createReasoningProvider — openai mode", () => {
  it("routes the openai mode to buildOpenaiPort with the OpenAI default model", () => {
    const openaiPort = { sendToProvider: vi.fn() } as unknown as ProviderPort;
    const buildOpenaiPort = vi.fn(() => openaiPort);
    const buildGeminiPort = vi.fn();
    const result = createReasoningProvider(
      { confidential: false, model: null },
      {
        localReasoningAvailable: false,
        globalReasoningMode: "openai",
        buildGeminiPort,
        buildOpenaiPort,
        buildAnthropicPort: vi.fn(),
        buildLocalPort: vi.fn(),
      },
    );

    expect(result).toMatchObject({ ok: true, modelId: "gpt-6.1-sol", reasoningMode: "openai" });
    expect(buildOpenaiPort).toHaveBeenCalledWith(expect.anything(), "gpt-6.1-sol");
    expect(buildGeminiPort).not.toHaveBeenCalled();
  });

  it("ignores a profile model override that is not a gpt-* id", () => {
    const buildOpenaiPort = vi.fn(() => ({ sendToProvider: vi.fn() }) as unknown as ProviderPort);
    createReasoningProvider(
      { confidential: false, model: "gemini-3.5-flash" },
      {
        localReasoningAvailable: false,
        globalReasoningMode: "openai",
        buildGeminiPort: vi.fn(),
        buildOpenaiPort,
        buildAnthropicPort: vi.fn(),
        buildLocalPort: vi.fn(),
      },
    );

    expect(buildOpenaiPort).toHaveBeenCalledWith(expect.anything(), "gpt-6.1-sol");
  });
});

describe("createReasoningProvider — anthropic mode (ADR-0031)", () => {
  it("routes the anthropic mode to buildAnthropicPort with Claude Sonnet 5.5", () => {
    const anthropicPort = { sendToProvider: vi.fn() } as unknown as ProviderPort;
    const buildAnthropicPort = vi.fn(() => anthropicPort);
    const buildGeminiPort = vi.fn();
    const buildOpenaiPort = vi.fn();
    const result = createReasoningProvider(
      { confidential: false, model: null },
      {
        localReasoningAvailable: false,
        globalReasoningMode: "anthropic",
        buildGeminiPort,
        buildOpenaiPort,
        buildAnthropicPort,
        buildLocalPort: vi.fn(),
      },
    );

    expect(result).toMatchObject({
      ok: true,
      modelId: "claude-sonnet-5-5",
      reasoningMode: "anthropic",
    });
    expect(result.ok && result.port).toBe(anthropicPort);
    expect(buildAnthropicPort).toHaveBeenCalledWith(expect.anything(), "claude-sonnet-5-5");
    expect(buildGeminiPort).not.toHaveBeenCalled();
    expect(buildOpenaiPort).not.toHaveBeenCalled();
  });

  it("ignores a profile model override that is not a claude-* id", () => {
    const buildAnthropicPort = vi.fn(
      () => ({ sendToProvider: vi.fn() }) as unknown as ProviderPort,
    );
    createReasoningProvider(
      { confidential: false, model: "gpt-6-sol" },
      {
        localReasoningAvailable: false,
        globalReasoningMode: "anthropic",
        buildGeminiPort: vi.fn(),
        buildOpenaiPort: vi.fn(),
        buildAnthropicPort,
        buildLocalPort: vi.fn(),
      },
    );

    expect(buildAnthropicPort).toHaveBeenCalledWith(expect.anything(), "claude-sonnet-5-5");
  });

  it("never constructs the Anthropic client for a confidential profile, even with anthropic chosen", () => {
    const buildAnthropicPort = vi.fn();
    const buildLocalPort = vi.fn(
      () => ({ ok: true, port: FAKE_LOCAL_PORT, modelId: "qwen" }) as const,
    );
    const result = createReasoningProvider(
      { confidential: true, model: "claude-opus-5-5" },
      {
        localReasoningAvailable: true,
        globalReasoningMode: "anthropic",
        buildGeminiPort: vi.fn(),
        buildOpenaiPort: vi.fn(),
        buildAnthropicPort,
        buildLocalPort,
      },
    );

    expect(result).toMatchObject({ ok: true, reasoningMode: "local-llama" });
    expect(buildAnthropicPort).not.toHaveBeenCalled();
  });
});
