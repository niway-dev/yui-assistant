/**
 * The main-process composition of `@invisible-assistant/overlay-core/reasoning-session`'s
 * pure orchestration with this app's real dependencies: the `safeStorage`-backed
 * credential, the real Gemini SDK client factory, the real Gemini
 * `ProviderPort` implementation, and (Phase 11) the real local
 * `ProviderPort` over `llama-server`. This is the ONE function anything in
 * `apps/desktop` should call to get a reasoning provider for a profile —
 * never `createGeminiProvider`/`createGeminiSdkClient`/`createLocalProvider`
 * directly (see their own doc comments).
 *
 * The confidential hard stop's structural guarantee is unchanged by this
 * wrapper: `buildGeminiPort` is still only ever invoked by
 * `createReasoningProvider` after `resolveReasoningAccess` allowed the call,
 * with the same branded token — this file just supplies the *real* builder
 * instead of a test spy.
 *
 * The local-llama branch below is a deliberate exception to that "goes
 * through `createReasoningProvider`" rule: that pure package function still
 * hard-refuses `reasoningMode === "local-llama"` unconditionally (Phase 8's
 * placeholder for "this doesn't exist yet", left exactly as
 * `reasoning-session.test.ts` still asserts it — no local-reasoning task in
 * this plan touches that file). So this function calls the *same* two pure,
 * exported decision functions `createReasoningProvider` itself calls
 * internally — `resolveReasoningMode` and `resolveReasoningAccess` — before
 * `createReasoningProvider`, and only falls through to it for every case
 * this doesn't handle (confidential refusal, no server configured yet, or
 * the cloud path). That keeps the confidential gate's own logic in the one
 * place it has always lived; this file only adds a second, legitimate call
 * site of the same public decision.
 */

import {
  createReasoningProvider,
  type ReasoningSessionResult,
} from "@invisible-assistant/overlay-core/reasoning-session";
import { resolveReasoningAccess } from "@invisible-assistant/overlay-core/confidential-policy";
import {
  resolveReasoningMode,
  type ReasoningMode,
} from "@invisible-assistant/overlay-core/reasoning-selection";
import { LLM_CATALOG } from "@shared/models/llm-catalog";
import { createGeminiProvider } from "./gemini-provider";
import { createGeminiSdkClient } from "./gemini-sdk-client";
import { createLocalProvider } from "../reasoning/local-provider";
import type { CredentialsStore } from "./credentials-store";

export interface ReasoningProviderRequest {
  slug: string;
  confidential: boolean;
  /** `profile.md`'s frontmatter `model:` override (D12) — for `local-llama` this is a catalog entry `id`. */
  model?: string | null;
}

export interface ResolveReasoningProviderDeps {
  credentialsStore: CredentialsStore;
  profilesRoot: string;
  /** `AppSettings.reasoningMode` — the global preference (D14). */
  globalReasoningMode: ReasoningMode;
  /**
   * Whether *this build* has a working local reasoning engine available
   * right now. Always `false` today — a later task computes this for real
   * from the selected catalog entry and the runtime binary.
   */
  localReasoningAvailable: boolean;
  /**
   * `llama-server`'s own `baseUrl` (`llama-process.ts`'s `LlamaServerHandle`),
   * when one is running for this session. `undefined`/`null` until a later
   * task actually starts the server — without it, local-llama mode falls
   * through to `createReasoningProvider`'s existing "not available" refusal
   * even when `localReasoningAvailable` is true, since there is nothing to
   * send a request to yet.
   */
  localReasoningBaseUrl?: string | null;
}

/** D12's per-profile override, or the catalog's first entry when the profile does not pick one. */
function resolveLocalModelId(profileModelOverride: string | null | undefined): string {
  const trimmed = profileModelOverride?.trim();
  if (trimmed && trimmed.length > 0) return trimmed;
  const firstEntry = LLM_CATALOG.models[0];
  if (!firstEntry) throw new Error("reasoning-provider: LLM_CATALOG has no entries");
  return firstEntry.id;
}

/**
 * Resolves a `ProviderPort` for a profile, or a clear reason it refuses to.
 * Reads the stored credential once, up front — `buildGeminiPort` itself
 * stays a plain, synchronous function (matching
 * `ReasoningSessionDeps.buildGeminiPort`'s own signature) so the pure
 * package's gate keeps deciding allow/refuse with no `async` anywhere in
 * that decision.
 */
export async function resolveReasoningProvider(
  profile: ReasoningProviderRequest,
  deps: ResolveReasoningProviderDeps,
): Promise<ReasoningSessionResult> {
  const reasoningMode = resolveReasoningMode(
    { reasoningMode: deps.globalReasoningMode },
    { confidential: profile.confidential },
  );

  if (reasoningMode === "local-llama") {
    const access = resolveReasoningAccess({
      confidential: profile.confidential,
      localReasoningAvailable: deps.localReasoningAvailable,
    });
    if (access.allowed && deps.localReasoningBaseUrl) {
      return {
        ok: true,
        port: createLocalProvider(deps.localReasoningBaseUrl),
        modelId: resolveLocalModelId(profile.model),
        reasoningMode,
      };
    }
    // Either the confidential gate refused it, or it was allowed but no
    // server is actually running yet — `createReasoningProvider` reproduces
    // both of those exact, already-tested refusals below, so no
    // Gemini-specific work (reading the stored API key) is ever reached for
    // this mode.
  }

  const apiKey = await deps.credentialsStore.getGeminiApiKey();

  return createReasoningProvider(
    { confidential: profile.confidential, model: profile.model },
    {
      localReasoningAvailable: deps.localReasoningAvailable,
      globalReasoningMode: deps.globalReasoningMode,
      buildGeminiPort: (_token, _modelId) => {
        if (!apiKey) {
          // Constructing a port that immediately reports a clear error is
          // preferable to throwing here: a missing credential is an
          // ordinary, expected state in this environment (no key exists at
          // all) and this keeps the failure on the same "error" event
          // channel every other provider failure already uses, rather than
          // a second, thrown-exception failure mode a caller must also
          // handle.
          return {
            async *sendToProvider() {
              yield {
                type: "error" as const,
                message: "No Gemini API key is configured yet — add one in Settings before asking.",
              };
            },
          };
        }
        const client = createGeminiSdkClient(apiKey);
        return createGeminiProvider({
          client,
          profilesRoot: deps.profilesRoot,
          profileSlug: profile.slug,
        });
      },
    },
  );
}
