/**
 * What "Test" under the Gemini API key reports back. The renderer never sees
 * the key; it sees whether one real, minimal call with it succeeded.
 */
export type GeminiKeyVerification =
  | { ok: true; model: string }
  | {
      ok: false;
      /** Google's own error text when the call failed, or the app's one-line reason when it never got that far (no key stored). Shown verbatim. */
      message: string;
    };
