import type { GeminiKeyVerification, KeyVerificationWarning } from "@shared/types/credentials";

/** Shared by the three key tests: a model that stopped with nothing visible because thinking used up the output ceiling. */
export const KEY_TEST_NO_ROOM_MESSAGE =
  "The key works, but the model ran out of room before answering.";

/**
 * Tests every model of a provider's chain, in parallel, one bounded request
 * each. The key passes if the default model (the first) answers; a fallback
 * that does not is a warning, because a fallback is only used when the default
 * fails and a transient `503` on it at test time says little about the key
 * (spec 2026-10-13, D11). A fallback's failure is never silent: before this,
 * only the default was tested, so a fallback id that no longer existed was
 * found out in the middle of a live call.
 */
export async function verifyModelChain(
  models: readonly string[],
  verifyOne: (model: string) => Promise<GeminiKeyVerification>,
): Promise<GeminiKeyVerification> {
  const [defaultModel, ...fallbacks] = models;
  if (defaultModel === undefined) return { ok: false, message: "No model to test." };
  const [defaultResult, ...fallbackResults] = await Promise.all(models.map(verifyOne));
  if (!defaultResult || !defaultResult.ok) {
    return defaultResult ?? { ok: false, message: "No model to test." };
  }
  const warnings: KeyVerificationWarning[] = [];
  fallbackResults.forEach((result, index) => {
    const model = fallbacks[index];
    if (model !== undefined && !result.ok) warnings.push({ model, message: result.message });
  });
  return {
    ok: true,
    model: defaultModel,
    ...(fallbacks.length > 0 ? { models: [...models] } : {}),
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}
