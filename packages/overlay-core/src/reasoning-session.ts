/**
 * Orchestrates the confidential hard stop and the two-axes selection into
 * the one function anything wanting a reasoning provider actually calls.
 * This is the structural seam that makes the hard stop unbypassable in
 * practice, not just in principle: `deps.buildGeminiPort` is the *only* way
 * this module ever obtains a concrete `ProviderPort`, and it is called with
 * a `ReasoningAccessToken` — a value {@link resolveReasoningAccess} in
 * `confidential-policy.ts` is the only function able to produce (see that
 * module's doc comment for the full reasoning). A confidential profile with
 * no local reasoning available therefore never reaches the line that would
 * call `deps.buildGeminiPort` at all — proven directly by
 * `reasoning-session.test.ts`'s "never constructs the adapter" case, which
 * asserts the injected builder was never invoked, not merely that its result
 * was discarded.
 */

import { resolveReasoningAccess } from "./confidential-policy";
import type { ReasoningAccessToken } from "./confidential-policy";
import {
  resolveGeminiModelId,
  resolveReasoningMode,
  type ReasoningMode,
} from "./reasoning-selection";
import type { ProviderPort } from "./provider-port";

export interface ReasoningSessionProfile {
  confidential: boolean;
  /** `profile.md`'s frontmatter `model:` override (D12) — `undefined`/`null`/blank means "use the shipped default." */
  model?: string | null;
}

export interface ReasoningSessionDeps {
  /**
   * Whether *this build* has a working local reasoning engine available
   * right now. Always `false` in this build — Phase 11 does not exist yet.
   * A real parameter (not hardcoded) so Phase 11 only changes what it passes.
   */
  localReasoningAvailable: boolean;
  /** `AppSettings.reasoningMode` — the global preference (D14). */
  globalReasoningMode: ReasoningMode;
  /**
   * Constructs the real, network-capable Gemini-backed `ProviderPort`.
   * Invoked *only* when {@link resolveReasoningAccess} allowed the call —
   * see the module doc. Takes the resolved model id too, so the caller never
   * has to re-derive D12's override logic itself.
   */
  buildGeminiPort: (token: ReasoningAccessToken, modelId: string) => ProviderPort;
}

export type ReasoningSessionResult =
  | { ok: true; port: ProviderPort; modelId: string; reasoningMode: ReasoningMode }
  | { ok: false; reason: string; reasoningMode: ReasoningMode };

export function createReasoningProvider(
  profile: ReasoningSessionProfile,
  deps: ReasoningSessionDeps,
): ReasoningSessionResult {
  const reasoningMode = resolveReasoningMode({ reasoningMode: deps.globalReasoningMode }, profile);

  // The privacy gate runs first and unconditionally — even when the resolved
  // mode already happens to be "local-llama" for an unrelated reason, this
  // is still the one and only place that decides whether a cloud adapter may
  // ever be constructed for this profile.
  const access = resolveReasoningAccess({
    confidential: profile.confidential,
    localReasoningAvailable: deps.localReasoningAvailable,
  });
  if (!access.allowed) {
    return { ok: false, reason: access.reason, reasoningMode };
  }

  if (reasoningMode === "local-llama") {
    // Access was allowed above (the profile isn't confidential, or local
    // reasoning genuinely exists) but the resolved axis still points at
    // local reasoning, which this build doesn't implement yet (Phase 11).
    // Deliberately a different, non-privacy reason from the branch above.
    return {
      ok: false,
      reason: "Local reasoning is not available yet in this build (Phase 11 has not been built).",
      reasoningMode,
    };
  }

  const modelId = resolveGeminiModelId(profile.model);
  const port = deps.buildGeminiPort(access.token, modelId);
  return { ok: true, port, modelId, reasoningMode };
}
