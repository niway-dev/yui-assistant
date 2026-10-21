/**
 * Orchestrates the confidential hard stop and the two-axes selection into
 * the one function anything wanting a reasoning provider actually calls.
 * This is the structural seam that makes the hard stop unbypassable in
 * practice, not just in principle: `deps.buildGeminiPort` and
 * `deps.buildLocalPort` are the *only* ways this module ever obtains a
 * concrete `ProviderPort`, and both are called with a
 * `ReasoningAccessToken` — a value {@link resolveReasoningAccess} in
 * `confidential-policy.ts` is the only function able to produce (see that
 * module's doc comment for the full reasoning). A confidential profile with
 * no local reasoning available therefore never reaches the line that would
 * call either builder at all — proven directly by
 * `reasoning-session.test.ts`'s "never constructs the adapter" case, which
 * asserts the injected builders were never invoked, not merely that a
 * result was discarded.
 *
 * This is also the *one and only place* that decides which builder a
 * resolved mode reaches: `reasoningMode === "local-llama"` always means
 * `deps.buildLocalPort`, `"gemini"` always means `deps.buildGeminiPort`,
 * `"openai"` always means `deps.buildOpenaiPort`, `"anthropic"` always means
 * `deps.buildAnthropicPort` —
 * nothing calling this module ever re-derives that routing itself. This
 * module has no notion of *which* local model to run (that lives in the
 * app's own catalog, outside this pure package), so `buildLocalPort`
 * returns the model id alongside the port; and unlike `buildGeminiPort`
 * (which always succeeds, deferring a missing credential to an
 * immediately-erroring port — see `reasoning-provider.ts`), `buildLocalPort`
 * may report `{ ok: false, reason }`: a local port genuinely not existing
 * yet (no model on disk, no runtime) is caught here as a refusal rather than
 * deferred to a port a caller would then have to run to find out. This
 * module does not invent that `reason` itself — it passes the builder's own
 * string straight through — because a pure package has no way to know
 * whether the actual cause is "no model downloaded", "model downloaded but
 * unverified", or "server not started yet"; only `apps/desktop`, which owns
 * that environment, can justify the wording. That is different in kind from
 * the privacy refusal a few lines above, whose string this module *does*
 * own outright (`confidential-policy.ts` states a policy, not an
 * environment fact) — `reasoning-session.test.ts` asserts the two stay
 * distinguishable rather than relying on either one's specific wording.
 */

import { resolveReasoningAccess } from "./confidential-policy";
import type { ReasoningAccessToken } from "./confidential-policy";
import {
  resolveAnthropicModelId,
  resolveGeminiModelId,
  resolveOpenaiModelId,
  resolveReasoningMode,
  type ReasoningMode,
} from "./reasoning-selection";
import type { ProviderPort } from "./provider-port";
import type { EffortLevel, RequestKind } from "@invisible-assistant/domain/answering";

export interface ReasoningSessionProfile {
  confidential: boolean;
  /** `profile.md`'s frontmatter `model:` override (D12) — `undefined`/`null`/blank means "use the shipped default." */
  model?: string | null;
}

export interface ReasoningSessionDeps {
  /**
   * Whether *this build* has a working local reasoning engine available
   * right now. Computed for real in production
   * (`apps/desktop/src/main/ai/reasoning-provider.ts`'s
   * `computeLocalReasoningAvailable`, from the *selected* catalog entry —
   * the LOCAL model in `AppSettings.answers`, chosen in Settings' language-model
   * control — and the runtime binary on disk) and passed in here as a plain
   * boolean — this pure package still never touches a catalog, a
   * filesystem, or anything else environment-specific to work that out
   * itself.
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
  /**
   * Constructs the OpenAI-backed `ProviderPort`, under the same guarantee as
   * `buildGeminiPort`: reached only once {@link resolveReasoningAccess}
   * allowed a cloud call, and only for the `"openai"` mode.
   */
  buildOpenaiPort: (token: ReasoningAccessToken, modelId: string) => ProviderPort;
  /**
   * Constructs the Anthropic-backed `ProviderPort` (ADR-0031), under the same
   * guarantee as `buildGeminiPort`: reached only once
   * {@link resolveReasoningAccess} allowed a cloud call, and only for the
   * `"anthropic"` mode.
   */
  buildAnthropicPort: (token: ReasoningAccessToken, modelId: string) => ProviderPort;
  /**
   * Constructs the real, `llama-server`-backed local `ProviderPort` and
   * names the model id it runs. Invoked *only* when
   * {@link resolveReasoningAccess} allowed the call and the resolved mode is
   * `"local-llama"` — the same structural guarantee as `buildGeminiPort`.
   * Reports `{ ok: false, reason }` when a local port genuinely cannot be
   * built right now (no model on disk, no runtime running yet) — the
   * caller's own, specific, justified wording, passed straight through by
   * {@link createReasoningProvider} rather than replaced with a sentence
   * this pure package would have to invent about the user's machine.
   */
  buildLocalPort: (
    token: ReasoningAccessToken,
  ) => { ok: true; port: ProviderPort; modelId: string } | { ok: false; reason: string };
}

export type ReasoningSessionResult =
  | {
      ok: true;
      port: ProviderPort;
      modelId: string;
      reasoningMode: ReasoningMode;
      /**
       * Effort for one request kind, from the answering registry. Absent when the
       * composition root did not attach one; `undefined` from it means the model has
       * no effort option (local), so the request carries no `reasoningEffort`.
       */
      effortFor?: (kind: RequestKind) => EffortLevel | undefined;
    }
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
    // local reasoning — the builder itself decides whether a port can
    // actually be built right now, and supplies its own reason when it
    // cannot. That reason is passed through verbatim, never replaced or
    // supplemented here — a deliberately different, non-privacy refusal
    // from the branch above, in both cause and in who owns the wording.
    const built = deps.buildLocalPort(access.token);
    if (!built.ok) {
      return { ok: false, reason: built.reason, reasoningMode };
    }
    return { ok: true, port: built.port, modelId: built.modelId, reasoningMode };
  }

  if (reasoningMode === "openai") {
    const modelId = resolveOpenaiModelId(profile.model);
    const port = deps.buildOpenaiPort(access.token, modelId);
    return { ok: true, port, modelId, reasoningMode };
  }

  if (reasoningMode === "anthropic") {
    const modelId = resolveAnthropicModelId(profile.model);
    const port = deps.buildAnthropicPort(access.token, modelId);
    return { ok: true, port, modelId, reasoningMode };
  }

  const modelId = resolveGeminiModelId(profile.model);
  const port = deps.buildGeminiPort(access.token, modelId);
  return { ok: true, port, modelId, reasoningMode };
}
