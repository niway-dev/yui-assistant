/**
 * The minimal, structural slice of `@google/genai`'s real, current SDK shape
 * (`ai.models.generateContentStream({model, contents, config})`, confirmed
 * directly against the SDK's own README and shipped `.d.ts` at
 * `@google/genai@2.21.0`, per this phase's own "fetch the real docs, do not
 * assume" instruction) that `gemini-text-adapter.ts` actually calls.
 *
 * Kept as our own structural interface — not `import type { GoogleGenAI }
 * from "@google/genai"` — specifically so a unit test can inject a fake
 * object satisfying this exact shape without ever constructing a real
 * `GoogleGenAI` client (which requires a key string even to construct; see
 * `gemini-sdk-client.ts`). The real client happens to satisfy this
 * structural type today because it *is* the shape the real SDK exposes —
 * confirmed by `gemini-text-adapter.test.ts`'s own type-level assertion, not
 * merely assumed.
 */

export interface GeminiFunctionCall {
  name?: string;
  args?: Record<string, unknown>;
  id?: string;
}

export interface GeminiPart {
  text?: string;
  functionCall?: GeminiFunctionCall;
  /** `true` on a part that carries the model's thinking, never its answer. */
  thought?: boolean;
  /**
   * An opaque token for the model's reasoning at this point. Gemini 3 requires
   * the one on a function call to come back on the follow-up request, or it
   * answers with a 400 ("missing a `thought_signature`").
   */
  thoughtSignature?: string;
}

export interface GeminiCandidate {
  content?: { parts?: GeminiPart[] };
  finishReason?: string;
}

/**
 * Gemini's own usage report, carried on each streamed chunk. The counts are
 * cumulative across the whole response — the LAST chunk that carries this
 * field is the authoritative one, not a sum across chunks.
 */
export interface GeminiUsageMetadata {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  totalTokenCount?: number;
  cachedContentTokenCount?: number;
  /** Thinking tokens: billed as output, but not part of `candidatesTokenCount`. */
  thoughtsTokenCount?: number;
}

export interface GeminiStreamChunk {
  candidates?: GeminiCandidate[];
  usageMetadata?: GeminiUsageMetadata;
  /** Set when the prompt itself was blocked; such a response has no candidates. */
  promptFeedback?: { blockReason?: string };
}

export interface GeminiFunctionDeclaration {
  name: string;
  description?: string;
  parametersJsonSchema?: unknown;
}

export interface GeminiContentPart {
  text?: string;
  inlineData?: { mimeType: string; data: string };
  functionCall?: GeminiFunctionCall;
  functionResponse?: { name: string; response: unknown };
  /** Replayed on a model `functionCall` part; see {@link GeminiPart.thoughtSignature}. */
  thoughtSignature?: string;
}

export interface GeminiContent {
  role: "user" | "model";
  parts: GeminiContentPart[];
}

export interface GeminiGenerateContentConfig {
  abortSignal?: AbortSignal;
  maxOutputTokens?: number;
  /**
   * Two generations of the same knob, both real in the current SDK: Gemini
   * 2.5 takes a `thinkingBudget` token count, Gemini 3 takes a
   * `thinkingLevel` and accepts `thinkingBudget` only for backwards
   * compatibility. Both optional so a call site can send whichever its model
   * actually supports.
   */
  thinkingConfig?: { thinkingBudget?: number; thinkingLevel?: "low" | "medium" | "high" };
  systemInstruction?: string;
  tools?: Array<{ functionDeclarations: GeminiFunctionDeclaration[] }>;
}

export interface GeminiGenerateContentParams {
  model: string;
  contents: GeminiContent[];
  config?: GeminiGenerateContentConfig;
}

export interface GeminiSdkClient {
  models: {
    generateContentStream(
      params: GeminiGenerateContentParams,
    ): Promise<AsyncIterable<GeminiStreamChunk>>;
  };
}
