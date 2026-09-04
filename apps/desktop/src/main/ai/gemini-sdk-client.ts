import { GoogleGenAI } from "@google/genai";
import type { GeminiSdkClient } from "./gemini-sdk-types";

/**
 * The one place `new GoogleGenAI(...)` is ever called in production code.
 * Real Gemini SDK client construction requires an API key string even to
 * construct (per `@google/genai`'s own README) — that key comes from
 * `credentials-store.ts`'s `safeStorage`-decrypted value, never a literal in
 * source. No test ever calls this function: every adapter/provider unit
 * test injects a fake `GeminiSdkClient` directly (see `gemini-text-adapter.test.ts`
 * and `gemini-provider.test.ts`) so nothing here is ever exercised with a
 * real or even a placeholder key — this file exists purely as the seam a
 * real run wires up.
 */
export function createGeminiSdkClient(apiKey: string): GeminiSdkClient {
  return new GoogleGenAI({ apiKey }) as unknown as GeminiSdkClient;
}
