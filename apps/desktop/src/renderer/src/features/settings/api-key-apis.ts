import type { ApiKeyApi } from "./api-key-row";

/** Built once at module scope, so `ApiKeyRow`'s effect does not re-run on every render. */
export const GEMINI_KEY_API: ApiKeyApi = {
  hasKey: () => window.api.credentials.geminiHasKey(),
  setKey: (apiKey) => window.api.credentials.geminiSetKey(apiKey),
  clearKey: () => window.api.credentials.geminiClearKey(),
  verifyKey: () => window.api.credentials.geminiVerifyKey(),
};

export const OPENAI_KEY_API: ApiKeyApi = {
  hasKey: () => window.api.credentials.openaiHasKey(),
  setKey: (apiKey) => window.api.credentials.openaiSetKey(apiKey),
  clearKey: () => window.api.credentials.openaiClearKey(),
  verifyKey: () => window.api.credentials.openaiVerifyKey(),
};

export const ANTHROPIC_KEY_API: ApiKeyApi = {
  hasKey: () => window.api.credentials.anthropicHasKey(),
  setKey: (apiKey) => window.api.credentials.anthropicSetKey(apiKey),
  clearKey: () => window.api.credentials.anthropicClearKey(),
  verifyKey: () => window.api.credentials.anthropicVerifyKey(),
};
