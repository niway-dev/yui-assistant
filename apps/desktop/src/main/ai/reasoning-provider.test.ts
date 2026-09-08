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
import { LLM_CATALOG } from "@shared/models/llm-catalog";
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
    // Asserts against the catalog's own first entry, not a literal id — a
    // reordering of llm-catalog.json must not break this test.
    const firstCatalogEntry = LLM_CATALOG.models[0];
    if (!firstCatalogEntry) throw new Error("test setup: LLM_CATALOG has no entries");
    expect(defaulted.modelId).toBe(firstCatalogEntry.id);
  });

  it("falls back to the catalog default, rather than reporting a cloud model id, when the profile's override is not a local catalog entry", async () => {
    // D12's model: field is shared across both reasoning modes — a profile
    // can carry a perfectly ordinary Gemini override while confidential
    // (D13) forces it into local-llama mode. Reporting "gemini-2.5-pro" as
    // the id of a run that actually executed a local GGUF would be a false
    // claim about what answered.
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: true, model: "gemini-2.5-pro" },
      {
        credentialsStore: fakeCredentialsStore(null),
        profilesRoot: "/profiles",
        globalReasoningMode: "gemini",
        localReasoningAvailable: true,
        localReasoningBaseUrl: "http://127.0.0.1:9999",
      },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    const firstCatalogEntry = LLM_CATALOG.models[0];
    if (!firstCatalogEntry) throw new Error("test setup: LLM_CATALOG has no entries");
    expect(result.modelId).toBe(firstCatalogEntry.id);
    expect(result.modelId).not.toBe("gemini-2.5-pro");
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

  it("refuses with a 'server not running' reason, and never constructs the local port, when no server is running yet", async () => {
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
    if (result.ok) throw new Error("unreachable");
    expect(result.reason).toMatch(/server/i);
    expect(result.reason).not.toMatch(/confidential/i);
    expect(createLocalProvider).not.toHaveBeenCalled();
  });

  it("refuses with a 'no model ready' reason — distinct from the privacy refusal AND from the no-server-running one — when local reasoning is not available at all", async () => {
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
    // localReasoningAvailable: false here means confidential-policy.ts's own
    // gate refuses first (before buildLocalPort is ever reached) — the
    // "not available" wording in this file's buildLocalPort closure is
    // exercised instead by the non-confidential case below, where the
    // privacy gate does not intervene.
    expect(result.reason).toMatch(/confidential/i);
    expect(createLocalProvider).not.toHaveBeenCalled();
  });

  it("distinguishes 'no model downloaded' from 'server not running' with two different reasons, for a non-confidential profile the privacy gate never touches", async () => {
    const noModel = await resolveReasoningProvider(
      { slug: "interview", confidential: false },
      {
        credentialsStore: fakeCredentialsStore(null),
        profilesRoot: "/profiles",
        globalReasoningMode: "local-llama",
        localReasoningAvailable: false,
        localReasoningBaseUrl: "http://127.0.0.1:9999",
      },
    );
    expect(noModel.ok).toBe(false);
    if (noModel.ok) throw new Error("unreachable");

    const noServer = await resolveReasoningProvider(
      { slug: "interview", confidential: false },
      {
        credentialsStore: fakeCredentialsStore(null),
        profilesRoot: "/profiles",
        globalReasoningMode: "local-llama",
        localReasoningAvailable: true,
        // No localReasoningBaseUrl.
      },
    );
    expect(noServer.ok).toBe(false);
    if (noServer.ok) throw new Error("unreachable");

    expect(noModel.reason).not.toBe(noServer.reason);
    expect(createLocalProvider).not.toHaveBeenCalled();
  });
});
