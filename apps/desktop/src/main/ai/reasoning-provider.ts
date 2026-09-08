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

import { existsSync } from "node:fs";
import {
  createReasoningProvider,
  type ReasoningSessionResult,
} from "@invisible-assistant/overlay-core/reasoning-session";
import type { ReasoningMode } from "@invisible-assistant/overlay-core/reasoning-selection";
import {
  isRunnable,
  LLM_CATALOG,
  llmCatalogEntry,
  type ModelEntry,
} from "@shared/models/llm-catalog";
import { createGeminiProvider } from "./gemini-provider";
import { createGeminiSdkClient } from "./gemini-sdk-client";
import { createLocalProvider } from "../reasoning/local-provider";
import { llamaBinaryPath, llamaModelPath } from "../transcription/runtime-locator";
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
   * right now — computed by {@link computeLocalReasoningAvailable} below
   * from the catalog's own default entry and the runtime binary on disk.
   */
  localReasoningAvailable: boolean;
  /**
   * `llama-server`'s own `baseUrl` (`llama-process.ts`'s `LlamaServerHandle`),
   * when one is running for this session. Required, not optional: a
   * composition root must say explicitly that nothing is running (`null`)
   * rather than silently omit the field. `null` until a later task actually
   * starts the server — without it, `buildLocalPort` below reports it
   * cannot build a port yet, even when `localReasoningAvailable` is true,
   * since there is nothing to send a request to.
   */
  localReasoningBaseUrl: string | null;
}

/**
 * `LLM_CATALOG`'s own default entry. Both {@link resolveLocalModelId} (as
 * its fallback, when a profile's `model:` override does not name a local
 * catalog entry) and {@link computeLocalReasoningAvailable} (unconditionally,
 * today) read this one function, so neither can drift into reading a
 * *different* "first entry" than the other. That is narrower than saying
 * the two functions always judge the same entry, though:
 * `resolveLocalModelId` honours an override naming *any* catalog entry, not
 * only this default one — see `computeLocalReasoningAvailable`'s own doc
 * comment for why that divergence is latent rather than live today, and
 * what closes it.
 */
function defaultLlmCatalogEntry(): ModelEntry {
  const entry = LLM_CATALOG.models[0];
  if (!entry) throw new Error("reasoning-provider: LLM_CATALOG has no entries");
  return entry;
}

/**
 * Whether *this build* can actually run local reasoning right now (Phase 11
 * Task 4). Three things, all required:
 *
 * 1. The judged entry (`entry` below, `defaultLlmCatalogEntry()` by
 *    default — see that parameter's own doc just below) has been
 *    verified — `isRunnable` narrows to the measured half of the
 *    discriminated union, so an entry with no `bytes`/`sha256` at all
 *    (`llm-catalog.ts`'s `verified: false` shape) never passes.
 * 2. That entry's weight file genuinely sits on disk, at the fixed layout
 *    `runtime-locator.ts` already defines for it (`llamaModelPath`) —
 *    mirroring the Whisper side's own "on disk" check (`models.ipc.ts`'s
 *    `existsSync`) rather than inventing a second convention.
 * 3. The `llama-server` runtime binary this app expects is present at that
 *    same fixed layout (`llamaBinaryPath`).
 *
 * Every catalog entry ships `verified: false` as of this task — the
 * catalog is deliberately unmeasured, so no entry can pass step 1 yet (see
 * `llm-catalog.ts`'s own doc comment) — which means this reports `false` in
 * every real build today, honestly. It starts reporting `true` on its own,
 * with no code change here, the moment a later task ships a verified entry,
 * downloads its weights, and installs the binary.
 *
 * `entry` defaults to `defaultLlmCatalogEntry()` because no per-user
 * selection exists yet to judge instead — there is nothing else this build
 * could mean by "the" local model. Task 5 adds that selection (the spec's
 * "the selection that says which model the next session will reason
 * with"); once it exists, its caller is expected to pass the *selected*
 * entry here for real, the same way `AppSettings.transcriptionModelId`
 * already drives the equivalent choice on the Whisper side. Until then,
 * this parameter also happens to let tests exercise a verified entry
 * without a real 1.5 GB download: nothing in the real catalog is verified
 * yet, so the "happy path" (and the "verified but not on disk" case) are
 * otherwise unreachable from a build's actual data.
 *
 * A latent inconsistency this creates, not only after Task 5 but already
 * today: `resolveLocalModelId` below honours a profile's `model:` override
 * naming *any* catalog entry, not only this function's default — so once a
 * catalog entry is verified, a verified `models[0]` on disk could make this
 * report `true` for a profile whose `resolveLocalModelId` result is a
 * *different*, unverified entry, which `local-provider.ts` would then be
 * asked to run. Unreachable right now only because nothing in the catalog
 * is verified at all (this function returns `false` before that mismatch
 * could matter) — not because the two functions agree on which entry they
 * mean. Task 5's selection is what closes it for real: judging the
 * *selected* entry here, the same one `resolveLocalModelId` would resolve
 * to, makes the two agree by construction instead of by the catalog
 * happening to have nothing verified in it yet.
 */
export function computeLocalReasoningAvailable(
  userData: string,
  entry: ModelEntry = defaultLlmCatalogEntry(),
): boolean {
  if (!isRunnable(entry)) return false;
  return existsSync(llamaModelPath(userData, entry.file)) && existsSync(llamaBinaryPath(userData));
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
  return defaultLlmCatalogEntry().id;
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
