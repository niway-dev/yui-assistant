/**
 * The confidential hard-stop test, isolated at the real `apps/desktop`
 * composition level (not just the pure `overlay-core` package): proves that
 * for a confidential profile with no local reasoning available, this app's
 * own real Gemini SDK client factory and real Gemini `ProviderPort`
 * constructor are NEVER called — not merely that their result is discarded.
 * `vi.mock` replaces both modules with spies so a call is unambiguous.
 */

import { collectProviderResponse } from "@invisible-assistant/overlay-core/provider-port";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createGeminiSdkClient } from "./gemini-sdk-client";
import { createGeminiProvider } from "./gemini-provider";
import { createLocalProvider } from "../reasoning/local-provider";
import { resolveReasoningProvider } from "./reasoning-provider";
import type { CredentialsStore } from "./credentials-store";

vi.mock("./gemini-sdk-client", () => ({
  createGeminiSdkClient: vi.fn(() => ({ models: { generateContentStream: vi.fn() } })),
}));
vi.mock("./gemini-provider", () => ({
  createGeminiProvider: vi.fn(() => ({
    sendToProvider: async function* () {
      yield { type: "done", text: "unused", finishReason: "stop" };
    },
  })),
}));
vi.mock("../reasoning/local-provider", () => ({
  createLocalProvider: vi.fn(() => ({
    sendToProvider: async function* () {
      yield { type: "done", text: "unused", finishReason: "stop" };
    },
  })),
}));

function fakeCredentialsStore(apiKey: string | null): CredentialsStore {
  return { getGeminiApiKey: vi.fn(async () => apiKey) } as unknown as CredentialsStore;
}

beforeEach(() => {
  vi.mocked(createGeminiSdkClient).mockClear();
  vi.mocked(createGeminiProvider).mockClear();
  vi.mocked(createLocalProvider).mockClear();
});

describe("resolveReasoningProvider — the confidential hard stop, at the real apps/desktop composition level", () => {
  it("refuses a confidential profile and NEVER constructs the real Gemini SDK client or provider", async () => {
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: true, model: null },
      {
        credentialsStore: fakeCredentialsStore("a-real-looking-but-fake-key"),
        profilesRoot: "/does/not/matter",
        globalReasoningMode: "gemini",
        localReasoningAvailable: false,
      },
    );

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("unreachable");
    expect(result.reason).toMatch(/confidential/i);
    expect(createGeminiSdkClient).not.toHaveBeenCalled();
    expect(createGeminiProvider).not.toHaveBeenCalled();
  });

  it("allows a non-confidential profile and constructs the real client/provider with the stored key", async () => {
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: false, model: "gemini-2.5-pro" },
      {
        credentialsStore: fakeCredentialsStore("a-real-looking-but-fake-key"),
        profilesRoot: "/profiles",
        globalReasoningMode: "gemini",
        localReasoningAvailable: false,
      },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.modelId).toBe("gemini-2.5-pro");
    expect(createGeminiSdkClient).toHaveBeenCalledWith("a-real-looking-but-fake-key");
    expect(createGeminiProvider).toHaveBeenCalledWith(
      expect.objectContaining({ profilesRoot: "/profiles", profileSlug: "interview" }),
    );
  });

  it("when no API key is stored yet, still constructs a port (never throws) but that port immediately reports a clear error", async () => {
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: false },
      {
        credentialsStore: fakeCredentialsStore(null),
        profilesRoot: "/profiles",
        globalReasoningMode: "gemini",
        localReasoningAvailable: false,
      },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    // The real client/provider factories were never reached — there is
    // nothing to construct them with.
    expect(createGeminiSdkClient).not.toHaveBeenCalled();
    expect(createGeminiProvider).not.toHaveBeenCalled();

    await expect(
      collectProviderResponse(
        result.port.sendToProvider({ model: "gemini-2.5-flash", systemPrompt: "x", messages: [] }),
      ),
    ).rejects.toThrow(/No Gemini API key/);
  });
});

describe("resolveReasoningProvider — routes to the local ProviderPort when the resolved mode is local-llama", () => {
  it("returns the local port for a confidential profile once local reasoning is available and a server is running, never touching Gemini", async () => {
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: true, model: null },
      {
        credentialsStore: fakeCredentialsStore("unused"),
        profilesRoot: "/profiles",
        globalReasoningMode: "gemini",
        localReasoningAvailable: true,
        localReasoningBaseUrl: "http://127.0.0.1:9999",
      },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.reasoningMode).toBe("local-llama");
    expect(createLocalProvider).toHaveBeenCalledWith("http://127.0.0.1:9999");
    expect(createGeminiSdkClient).not.toHaveBeenCalled();
    expect(createGeminiProvider).not.toHaveBeenCalled();
  });

  it("uses the profile's model override as the local model id, and the catalog's first entry otherwise", async () => {
    const overridden = await resolveReasoningProvider(
      { slug: "interview", confidential: true, model: "llama-3.1-8b-instruct" },
      {
        credentialsStore: fakeCredentialsStore(null),
        profilesRoot: "/profiles",
        globalReasoningMode: "gemini",
        localReasoningAvailable: true,
        localReasoningBaseUrl: "http://127.0.0.1:9999",
      },
    );
    expect(overridden.ok).toBe(true);
    if (!overridden.ok) throw new Error("unreachable");
    expect(overridden.modelId).toBe("llama-3.1-8b-instruct");

    const defaulted = await resolveReasoningProvider(
      { slug: "interview", confidential: true, model: null },
      {
        credentialsStore: fakeCredentialsStore(null),
        profilesRoot: "/profiles",
        globalReasoningMode: "gemini",
        localReasoningAvailable: true,
        localReasoningBaseUrl: "http://127.0.0.1:9999",
      },
    );
    expect(defaulted.ok).toBe(true);
    if (!defaulted.ok) throw new Error("unreachable");
    expect(defaulted.modelId).toBe("phi-3.5-mini-instruct");
  });

  it("routes a non-confidential profile to local reasoning too, when the global preference resolves to local-llama", async () => {
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: false },
      {
        credentialsStore: fakeCredentialsStore("unused"),
        profilesRoot: "/profiles",
        globalReasoningMode: "local-llama",
        localReasoningAvailable: true,
        localReasoningBaseUrl: "http://127.0.0.1:9999",
      },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(createLocalProvider).toHaveBeenCalledTimes(1);
  });

  it("falls through to the existing refusal, and never constructs the local port, when no server is running yet", async () => {
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: true },
      {
        credentialsStore: fakeCredentialsStore(null),
        profilesRoot: "/profiles",
        globalReasoningMode: "gemini",
        localReasoningAvailable: true,
        // No localReasoningBaseUrl: local reasoning is "available" in the
        // sense of the catalog/binary, but nothing is actually listening yet.
      },
    );
    expect(result.ok).toBe(false);
    expect(createLocalProvider).not.toHaveBeenCalled();
  });

  it("still refuses (without constructing the local port) when local reasoning is not available at all", async () => {
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: true },
      {
        credentialsStore: fakeCredentialsStore(null),
        profilesRoot: "/profiles",
        globalReasoningMode: "gemini",
        localReasoningAvailable: false,
        localReasoningBaseUrl: "http://127.0.0.1:9999",
      },
    );
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("unreachable");
    expect(result.reason).toMatch(/confidential/i);
    expect(createLocalProvider).not.toHaveBeenCalled();
  });
});
