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
 *
 * `buildLocalPort` is the one place that owns the wording for "a local port
 * cannot be built right now" — `reasoning-session.ts` is a pure package with
 * no way to know *why* (no model downloaded, or a model downloaded but no
 * server running yet), so it passes this file's own `reason` straight
 * through rather than inventing one.
 */

import {
  createReasoningProvider,
  type ReasoningSessionResult,
} from "@invisible-assistant/overlay-core/reasoning-session";
import type { ReasoningMode } from "@invisible-assistant/overlay-core/reasoning-selection";
import { LLM_CATALOG, llmCatalogEntry } from "@shared/models/llm-catalog";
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

/**
 * D12's per-profile override, when it genuinely names a local catalog
 * entry — or the catalog's first entry otherwise. D12's `model:` field is
 * shared across both reasoning modes, so a profile can perfectly ordinarily
 * carry a *Gemini* model id (e.g. `"gemini-2.5-pro"`) while running under
 * `local-llama` (D13 forces that mode for a confidential profile,
 * regardless of what `model:` says). Reporting that string as the id of a
 * local run would be a false claim about what actually answered — worse
 * than falling back, since nothing would ever surface the mismatch. So the
 * override only applies here when it resolves to a real `LLM_CATALOG`
 * entry; anything else (a Gemini id, a typo, blank) is treated as "not
 * meant for this mode" and the default entry is used instead.
 */
function resolveLocalModelId(profileModelOverride: string | null | undefined): string {
  const trimmed = profileModelOverride?.trim();
  if (trimmed && trimmed.length > 0 && llmCatalogEntry(trimmed)) return trimmed;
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
        // Two genuinely distinct causes, each with its own honest wording —
        // unlike Gemini's missing-API-key case, neither can be deferred to
        // an immediately-erroring port, since there is nothing running yet
        // to hand a request to either way.
        if (!deps.localReasoningAvailable) {
          return {
            ok: false,
            reason: "No local model is ready to run yet — download one in Settings before asking.",
          };
        }
        if (!deps.localReasoningBaseUrl) {
          return {
            ok: false,
            reason: "The local model server is not running yet.",
          };
        }
        return {
          ok: true,
          port: createLocalProvider(deps.localReasoningBaseUrl),
          modelId: resolveLocalModelId(profile.model),
        };
      },
    },
  );
}
