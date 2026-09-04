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

function fakeCredentialsStore(apiKey: string | null): CredentialsStore {
  return { getGeminiApiKey: vi.fn(async () => apiKey) } as unknown as CredentialsStore;
}

beforeEach(() => {
  vi.mocked(createGeminiSdkClient).mockClear();
  vi.mocked(createGeminiProvider).mockClear();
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
