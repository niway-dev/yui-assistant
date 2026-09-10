/**
 * The confidential hard stop (N6 / D13): "A confidential profile never
 * leaves the machine — it fails loudly rather than falling back to the
 * cloud." `09-reimplementation-reference.md` §6, verbatim: "a confidential
 * profile with no local reasoning available refuses to run... Keep that
 * shape: a privacy guarantee that degrades quietly is not a guarantee."
 *
 * This module is the *entire* enforcement mechanism, and it is designed to
 * be structurally unbypassable rather than merely "usually checked":
 * {@link resolveReasoningAccess} is the only function in this codebase that
 * can produce a {@link ReasoningAccessToken}, and every real cloud-adapter
 * construction path (`apps/desktop/src/main/ai/reasoning-provider.ts`)
 * requires one as a parameter. The token's brand is a module-private
 * `unique symbol` that is never exported, so no other module can construct a
 * value TypeScript accepts as a `ReasoningAccessToken` without an explicit,
 * visible `as` cast — there is no accidental way to skip the gate and still
 * type-check. `reasoning-session.ts`'s own test proves the *runtime* half of
 * this: a confidential profile with no local reasoning available never
 * causes the injected adapter-construction function to be called at all,
 * not just that the call's *result* gets discarded.
 */

const reasoningAccessTokenBrand = Symbol("reasoningAccessToken");

/** Produced only by an *allowed* {@link resolveReasoningAccess} result — see the module doc. */
export interface ReasoningAccessToken {
  readonly [reasoningAccessTokenBrand]: true;
  /** Carried through for the adapter's own logging/telemetry; not itself part of the gate. */
  readonly confidential: boolean;
}

export interface ReasoningAccessInput {
  /** The profile's `confidential` frontmatter flag (D13; `profile.ts`'s `ProfileDocumentFields.confidential`). */
  confidential: boolean;
  /**
   * Whether *this build* has a working local reasoning engine available
   * right now. Phase 11's local reasoning now exists and computes this for
   * real (`apps/desktop/src/main/ai/reasoning-provider.ts`'s
   * `computeLocalReasoningAvailable`, from the catalog and the runtime
   * binary) — this policy has no need to know how; it only ever sees the
   * resulting boolean. Kept as a real parameter, not hardcoded here, so
   * Phase 11 only has to change what it passes in, never this policy.
   */
  localReasoningAvailable: boolean;
}

export type ReasoningAccessResult =
  | { allowed: true; token: ReasoningAccessToken }
  | { allowed: false; reason: string };

/**
 * The pure decision: given a profile's `confidential` flag and whether local
 * reasoning is available, decide allow/refuse. Needs zero network access and
 * is fully testable now — the whole point of this being a pure function.
 */
export function resolveReasoningAccess(input: ReasoningAccessInput): ReasoningAccessResult {
  if (input.confidential && !input.localReasoningAvailable) {
    return {
      allowed: false,
      reason:
        "This profile is marked confidential and no local reasoning model is available in this build yet, " +
        "so no cloud provider will be used for it. Nothing about this conversation was sent anywhere.",
    };
  }

  return {
    allowed: true,
    // The only place in the codebase this brand is ever assigned — see the module doc.
    token: {
      [reasoningAccessTokenBrand]: true,
      confidential: input.confidential,
    } as ReasoningAccessToken,
  };
}
