/**
 * The main-process composition of `@invisible-assistant/overlay-core/reasoning-session`'s
 * pure orchestration with this app's real dependencies: the `safeStorage`-backed
 * credential, the real Gemini SDK client factory, and the real Gemini
 * `ProviderPort` implementation. This is the ONE function anything in
 * `apps/desktop` should call to get a reasoning provider for a profile —
 * never `createGeminiProvider`/`createGeminiSdkClient` directly (see their
 * own doc comments).
 *
 * The confidential hard stop's structural guarantee is unchanged by this
 * wrapper: `buildGeminiPort` is still only ever invoked by
 * `createReasoningProvider` after `resolveReasoningAccess` allowed the call,
 * with the same branded token — this file just supplies the *real* builder
 * instead of a test spy.
 */

import {
  createReasoningProvider,
  type ReasoningSessionResult,
} from "@invisible-assistant/overlay-core/reasoning-session";
import type { ReasoningMode } from "@invisible-assistant/overlay-core/reasoning-selection";
import { createGeminiProvider } from "./gemini-provider";
import { createGeminiSdkClient } from "./gemini-sdk-client";
import type { CredentialsStore } from "./credentials-store";

export interface ReasoningProviderRequest {
  slug: string;
  confidential: boolean;
  /** `profile.md`'s frontmatter `model:` override (D12). */
  model?: string | null;
}

export interface ResolveReasoningProviderDeps {
  credentialsStore: CredentialsStore;
  profilesRoot: string;
  /** `AppSettings.reasoningMode` — the global preference (D14). */
  globalReasoningMode: ReasoningMode;
  /** Always `false` in this build — Phase 11 (local reasoning) has not been built yet. */
  localReasoningAvailable: boolean;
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
