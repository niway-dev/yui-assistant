import { describe, expect, it, vi } from "vitest";
import type { ReasoningSessionResult } from "@invisible-assistant/overlay-core/reasoning-session";
import type { AnswerPreferences, SessionSettings } from "@shared/types";
import { buildCallRecapProviderResolver } from "./call-recap-provider";

const GLOBAL: AnswerPreferences = {
  version: 1,
  tier: "CLOUD",
  vendor: "YUI",
  modelId: "yui-default",
  localModelId: "qwen-4b",
};

const SESSION_ANSWERS: AnswerPreferences = {
  version: 1,
  tier: "BYOK",
  vendor: "GEMINI",
  modelId: "gemini-3.8-flash",
  localModelId: "qwen-4b",
};

const port = { sendToProvider: vi.fn() };
const profile = { slug: "acme", confidential: false };

describe("buildCallRecapProviderResolver", () => {
  it("resolves against the recapped session's own recorded answers, not the global default", async () => {
    const resolveProviderWithAnswers = vi.fn(
      async (_profile: unknown, _answers: AnswerPreferences): Promise<ReasoningSessionResult> => ({
        ok: true,
        port,
        modelId: "gemini-3.8-flash",
        reasoningMode: "gemini",
      }),
    );
    const resolve = buildCallRecapProviderResolver({
      getGlobalAnswers: () => GLOBAL,
      getSessionSettings: async () => ({ answers: SESSION_ANSWERS }) as unknown as SessionSettings,
      resolveProviderWithAnswers,
    });
    const resolved = await resolve("s1", profile);
    expect(resolveProviderWithAnswers.mock.calls[0]![1]).toMatchObject({ tier: "BYOK" });
    expect(resolved.engine).toEqual({
      tier: "BYOK",
      vendor: "GEMINI",
      modelId: "gemini-3.8-flash",
    });
  });

  it("names the local model when a confidential profile fell back to it", async () => {
    const resolve = buildCallRecapProviderResolver({
      getGlobalAnswers: () => GLOBAL,
      getSessionSettings: async () => null,
      resolveProviderWithAnswers: async () => ({
        ok: true,
        port,
        modelId: "qwen-4b",
        reasoningMode: "local-llama",
      }),
    });
    expect((await resolve("s1", { ...profile, confidential: true })).engine).toEqual({
      tier: "LOCAL",
      vendor: "LLAMA_CPP",
      modelId: "qwen-4b",
    });
  });
});
