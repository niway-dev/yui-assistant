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
 * wrapper: both `buildGeminiPort` and `buildLocalPort` are still only ever
 * invoked by `createReasoningProvider` after `resolveReasoningAccess`
 * allowed the call, with the same branded token — this file just supplies
 * the *real* builders instead of test spies. Which builder a resolved mode
 * reaches is entirely `createReasoningProvider`'s own decision (see that
 * module's doc comment) — this file never re-derives that routing itself.
 */

import {
  createReasoningProvider,
  type ReasoningSessionResult,
} from "@invisible-assistant/overlay-core/reasoning-session";
import type { ReasoningMode } from "@invisible-assistant/overlay-core/reasoning-selection";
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
   * task actually starts the server — without it, `buildLocalPort` below
   * reports it cannot build a port yet, even when `localReasoningAvailable`
   * is true, since there is nothing to send a request to.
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
 * Reads the stored credential once, up front — both builders stay plain,
 * synchronous functions (matching `ReasoningSessionDeps`'s own signatures)
 * so the pure package's gate keeps deciding allow/refuse, and which builder
 * to reach, with no `async` anywhere in that decision.
 */
export async function resolveReasoningProvider(
  profile: ReasoningProviderRequest,
  deps: ResolveReasoningProviderDeps,
): Promise<ReasoningSessionResult> {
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
      buildLocalPort: (_token) => {
        // Unlike Gemini's missing-API-key case, this genuinely cannot build
        // anything yet without a running server — `null` lets
        // `createReasoningProvider` turn that into a refusal itself, rather
        // than this file inventing one.
        if (!deps.localReasoningAvailable || !deps.localReasoningBaseUrl) return null;
        return {
          port: createLocalProvider(deps.localReasoningBaseUrl),
          modelId: resolveLocalModelId(profile.model),
        };
      },
    },
  );
}
