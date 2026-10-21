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
import type { ProviderPort } from "@invisible-assistant/overlay-core/provider-port";
import {
  isRunnable,
  LLM_CATALOG,
  llmCatalogEntry,
  type ModelEntry,
} from "@shared/models/llm-catalog";
import { createGeminiProvider } from "./gemini-provider";
import { createOpenaiProvider } from "./openai-provider";
import { createAnthropicProvider } from "./anthropic-provider";
import { createGeminiSdkClient } from "./gemini-sdk-client";
import { log } from "../observability/log";
import { createLocalProvider } from "../reasoning/local-provider";
import {
  ANSWER_MODEL_INFO,
  answeringTreeFor,
  effortFor,
  toReasoningMode,
  type AnswerPreferences,
  type ModelNode,
  type RequestKind,
} from "@shared/types";
import { llamaBinaryPath, llamaModelPath } from "../transcription/runtime-locator";
import type { CredentialsStore } from "./credentials-store";

export interface ReasoningProviderRequest {
  slug: string;
  confidential: boolean;
  /** `profile.md`'s frontmatter `model:` override (D12) — for `local-llama` this is a catalog entry `id`. */
  model?: string | null;
  /**
   * Whether the provider may register the `searchProfileNotes` tool,
   * decided by `source-policy.ts` from the action and mode. A request whose
   * policy excludes profile material promises that no profile material
   * leaves the machine, and `ask-session.ts` keeps that promise for
   * everything it assembles itself — but a tool the model can call is a
   * second door, so the boundary has to reach the place the tool is
   * registered. Absent for a digest, which never has this tool.
   */
  notesTool?: boolean;
}

export interface ResolveReasoningProviderDeps {
  credentialsStore: CredentialsStore;
  profilesRoot: string;
  /**
   * The answer preferences to resolve against for this call, an explicit
   * argument this file never derives. `index.ts` builds the Ask, digest and
   * recap resolvers over the same underlying call (`resolveProviderWithMode`,
   * `session-manager.ts`): Ask passes the live session's own `answers`
   * (the global ones when no session is active), the digest passes the
   * digested session's recorded ones, and recap passes the recap selection.
   * The answering tree decides what actually answers: a choice it does not
   * allow (a stored CLOUD/YUI one) runs on the local model instead.
   */
  answers: AnswerPreferences;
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
  /** Production's request-owned runtime; the URL seam remains useful for adapter tests. */
  localReasoningPort?: ProviderPort;
}

/**
 * `LLM_CATALOG`'s own first entry — a last-resort default, not the value
 * either function below is actually driven by in production. Two callers:
 * {@link computeLocalReasoningAvailable}'s own default parameter, reached
 * only when a caller has no real entry to pass (tests, mainly — every
 * production caller passes an explicit entry, see that function's own doc
 * comment); and {@link resolveLocalModelId}'s own last-resort fallback,
 * reached only if neither a profile's `model:` override nor
 * `localModelIdFor(deps.answers)` (the selection
 * itself) resolves to a real catalog entry — which `settings-store.ts`'s
 * own `sanitize()` should make unreachable in practice, since a stored
 * local model id is validated against `llmCatalogEntry` on every read. Kept as a genuine fallback rather than removed, so a `ModelEntry`
 * is always producible even from a `ResolveReasoningProviderDeps` a test
 * assembles by hand with a bogus id.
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
 * 1. The judged entry (`entry` below) has been verified — `isRunnable`
 *    narrows to the measured half of the discriminated union, so an entry
 *    with no `bytes`/`sha256` at all (`llm-catalog.ts`'s `verified: false`
 *    shape) never passes.
 * 2. That entry's weight file genuinely sits on disk, at the fixed layout
 *    `runtime-locator.ts` already defines for it (`llamaModelPath`) —
 *    mirroring the Whisper side's own "on disk" check (`models.ipc.ts`'s
 *    `existsSync`) rather than inventing a second convention.
 * 3. The `llama-server` runtime binary this app expects is present at that
 *    same fixed layout (`llamaBinaryPath`).
 *
 * The developer setup installs verified entries. Other unmeasured
 * entries remain unavailable, even if somebody places a file at their path.
 *
 * `entry` defaults to `defaultLlmCatalogEntry()` only as a fallback for a
 * caller with no real selection to pass (tests, mainly) — `index.ts`'s own
 * composition (Phase 11 Task 5) passes the *selected* entry for real:
 * `llmCatalogEntry(localModelIdFor(answers))`, the same id
 * `resolveReasoningProvider` below threads into {@link resolveLocalModelId}
 * (C1, `final-review.md`). Both functions are driven from that one id, so judging anything other than the selected entry here cannot make
 * this diverge from what an actual local run reports — a person who selects
 * and downloads the catalog's second entry gets `true` about *that* entry,
 * and the run `resolveLocalModelId` resolves is the same one.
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
 * entry — or `selectedModelId` (`localModelIdFor(deps.answers)`,
 * the same id `computeLocalReasoningAvailable` above is judged against)
 * otherwise, falling back further to `defaultLlmCatalogEntry()` only if
 * even that fails to resolve. D12's `model:` field is shared across both
 * reasoning modes, so a profile can perfectly ordinarily carry a *Gemini*
 * model id (e.g. `"gemini-2.5-pro"`) while running under `local-llama` (D13
 * forces that mode for a confidential profile, regardless of what `model:`
 * says). Reporting that string as the id of a local run would be a false
 * claim about what actually answered — worse than falling back, since
 * nothing would ever surface the mismatch. So the override only applies
 * here when it resolves to a real `LLM_CATALOG` entry; anything else (a
 * Gemini id, a typo, blank) is treated as "not meant for this mode" and
 * `selectedModelId` is used instead — C1 (`final-review.md`): before
 * `selectedModelId` was threaded in here, this fell back to
 * `defaultLlmCatalogEntry()` unconditionally, which could name a *different*
 * entry than the one `computeLocalReasoningAvailable` had just judged
 * `true` for. Falling back to the selection first is what makes the two
 * agree.
 *
 * The blank-override fallback is silent by design — a blank override is the
 * ordinary case, and an ordinary Gemini id here is D12's field doing
 * exactly what it is for. But the same branch also catches a genuine typo
 * in a local catalog id, and there is no way for this function to tell the
 * two apart from the string alone. `resolveReasoningProvider` below logs
 * whenever a *non-blank* override fails to resolve, naming the profile and
 * what it fell back from — but that log sits behind both of
 * `buildLocalPort`'s early returns (`!localReasoningAvailable`,
 * `!localReasoningBaseUrl`), and `index.ts` hardcodes
 * `localReasoningBaseUrl: null` for the whole block, so it cannot fire in
 * any build this task ships — it reaches nobody, not a user, not a
 * developer, not a log file. The real catch for this typo is
 * `profile-editor.tsx`'s own validation on the `model:` field, at the
 * moment a person types it — see that file. This function's own return
 * value never changes regardless of either: the fallback behaviour itself
 * is unchanged by both.
 */
function resolveLocalModelId(
  profileModelOverride: string | null | undefined,
  selectedModelId: string,
): string {
  const trimmed = profileModelOverride?.trim();
  if (trimmed && trimmed.length > 0 && llmCatalogEntry(trimmed)) return trimmed;
  return llmCatalogEntry(selectedModelId) ? selectedModelId : defaultLlmCatalogEntry().id;
}

/**
 * The local catalog entry id a call runs on when it runs locally: the stored
 * `answers.localModelId`, whatever the tier. A BYOK user's confidential
 * profile, and the fallback for a coming-soon choice, answer on the model the
 * person chose and downloaded, not on the catalog default. `index.ts` judges
 * availability against this same id, so the flag and the model a local run
 * reports cannot diverge.
 */
export function localModelIdFor(answers: AnswerPreferences): string {
  return answers.localModelId;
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
  // The tree decides what answers: a choice it refuses (coming-soon CLOUD/YUI)
  // resolves to the local default, so no cloud adapter is built for it.
  const { effective } = answeringTreeFor(deps.answers);
  const globalReasoningMode = toReasoningMode(effective);
  const localReasoningModelId = localModelIdFor(deps.answers);

  const apiKey = await deps.credentialsStore.getGeminiApiKey();
  const openaiApiKey = await deps.credentialsStore.getOpenaiApiKey();
  const anthropicApiKey = await deps.credentialsStore.getAnthropicApiKey();

  const result = createReasoningProvider(
    { confidential: profile.confidential, model: profile.model },
    {
      localReasoningAvailable: deps.localReasoningAvailable,
      globalReasoningMode,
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
          withProfileNotesTool: profile.notesTool === true,
        });
      },
      buildOpenaiPort: (_token, _modelId) => {
        if (!openaiApiKey) {
          // Same reasoning as the missing Gemini key above.
          return {
            async *sendToProvider() {
              yield {
                type: "error" as const,
                message: "No OpenAI API key is configured yet — add one in Settings before asking.",
              };
            },
          };
        }
        return createOpenaiProvider({
          apiKey: openaiApiKey,
          profilesRoot: deps.profilesRoot,
          profileSlug: profile.slug,
          withProfileNotesTool: profile.notesTool === true,
        });
      },
      buildAnthropicPort: (_token, _modelId) => {
        if (!anthropicApiKey) {
          // Same reasoning as the missing Gemini key above.
          return {
            async *sendToProvider() {
              yield {
                type: "error" as const,
                message:
                  "No Anthropic API key is configured yet — add one in Settings before asking.",
              };
            },
          };
        }
        return createAnthropicProvider({
          apiKey: anthropicApiKey,
          profilesRoot: deps.profilesRoot,
          profileSlug: profile.slug,
          withProfileNotesTool: profile.notesTool === true,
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
            reason:
              "The selected local model or llama-server is missing. Run bun run setup:local from the repository root.",
          };
        }
        if (!deps.localReasoningPort && !deps.localReasoningBaseUrl) {
          return {
            ok: false,
            reason: "The local model server is not running yet.",
          };
        }
        const modelId = resolveLocalModelId(profile.model, localReasoningModelId);
        const trimmedOverride = profile.model?.trim();
        if (trimmedOverride && trimmedOverride.length > 0 && trimmedOverride !== modelId) {
          // See `resolveLocalModelId`'s own doc comment: this never changes
          // which model actually runs (still `modelId`, the fallback) — it
          // only makes the substitution visible somewhere, since it would
          // otherwise be silent in both the ordinary-Gemini-id case and the
          // genuine-typo case alike.
          log("warn", "provider.model_override", { profileSlug: profile.slug, model: modelId });
        }
        return {
          ok: true,
          port: deps.localReasoningPort ?? createLocalProvider(deps.localReasoningBaseUrl!),
          modelId,
        };
      },
    },
  );

  if (!result.ok) return result;
  // A model run on this Mac (the LOCAL tier, a confidential profile, or a fallback) has no
  // effort option, whatever model the stored choice names, so it gets no node.
  const modelNode: Pick<ModelNode, "options"> | null =
    result.reasoningMode === "local-llama"
      ? null
      : ((ANSWER_MODEL_INFO as Record<string, Pick<ModelNode, "options"> | undefined>)[
          effective.modelId
        ] ?? null);
  return {
    ...result,
    effortFor: (kind: RequestKind) => effortFor(deps.answers, kind, modelNode),
  };
}
