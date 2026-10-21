/** A fallback model that did not answer the test, with the provider's own message. */
export interface KeyVerificationWarning {
  model: string;
  message: string;
}

/**
 * What "Test" under the Gemini API key reports back. The renderer never sees
 * the key; it sees whether one real, minimal call with it succeeded.
 */
export type GeminiKeyVerification =
  | {
      ok: true;
      /** The provider's default model: the one that must work for the key to pass. */
      model: string;
      /** Every model the test tried, default first. Absent when only the default was tried. */
      models?: string[];
      /** Fallback models that failed. The key still passes: a fallback is used only when the default fails. */
      warnings?: KeyVerificationWarning[];
    }
  | {
      ok: false;
      /** The vendor's own error text when the call failed (any key fragment it echoes is redacted by main), or the app's one-line reason when it never got that far (no key stored). Shown as is. */
      message: string;
    };
