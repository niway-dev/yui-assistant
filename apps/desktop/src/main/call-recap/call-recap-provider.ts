import type { CallRecapProvider } from "@invisible-assistant/overlay-core/call-recap-run";
import { sessionAnswers, type SessionSettings } from "@shared/types";
import type {
  ReasoningProviderProfile,
  ReasoningProviderResolverDeps,
} from "../session/session-manager";

export type CallRecapProviderResolver = (
  sessionId: string,
  profile: ReasoningProviderProfile,
) => Promise<CallRecapProvider>;

/**
 * The recap resolves its engine exactly like the digest
 * (`buildDigestProviderResolver`): the recapped session's own recorded
 * `answers`, read by id, falling back to the global answers only for a
 * session with none; the profile's model override and the confidential gate
 * apply inside `resolveProviderWithAnswers`. Like the digest's, its deps have
 * no way to ask for the live session.
 *
 * It also says which engine ran, for the recap's header: a confidential
 * profile that fell back to the local model reports the local model, not the
 * cloud vendor the session had chosen.
 */
export function buildCallRecapProviderResolver(
  deps: ReasoningProviderResolverDeps & {
    getSessionSettings: (sessionId: string) => Promise<SessionSettings | null>;
  },
): CallRecapProviderResolver {
  return async (sessionId, profile) => {
    const settings = await deps.getSessionSettings(sessionId);
    const answers = settings ? sessionAnswers(settings) : deps.getGlobalAnswers();
    const provider = await deps.resolveProviderWithAnswers(profile, answers);
    if (provider.ok && provider.reasoningMode === "local-llama") {
      return {
        provider,
        engine: { tier: "LOCAL", vendor: "LLAMA_CPP", modelId: provider.modelId },
      };
    }
    return {
      provider,
      engine: {
        tier: answers.tier,
        vendor: answers.vendor,
        modelId: provider.ok ? provider.modelId : answers.modelId,
      },
    };
  };
}
