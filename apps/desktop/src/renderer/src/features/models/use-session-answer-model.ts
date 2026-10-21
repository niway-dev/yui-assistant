import { useSession } from "@renderer/features/session/session-context";
import { useProfileSummary } from "@renderer/features/widget/use-profile-summary";
import { type AnswerModel, resolveAnswerModel } from "./answer-model";

/**
 * The model the live session's Asks request first: its own frozen settings
 * and its profile, through {@link resolveAnswerModel}. `null` outside a
 * session. Read by the rail and by the panel's composer.
 */
export function useSessionAnswerModel(): AnswerModel | null {
  const { currentSession } = useSession();
  const summary = useProfileSummary(currentSession?.profileSlug ?? null);
  if (!currentSession) return null;
  return resolveAnswerModel({
    reasoningMode: currentSession.settings.reasoningMode,
    localReasoningModelId: currentSession.settings.localReasoningModelId,
    profile: summary,
  });
}
