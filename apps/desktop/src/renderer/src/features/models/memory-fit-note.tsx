import { useTranslations } from "@invisible-assistant/i18n";
import { fitsMachineMemory, type LlmModelState } from "@shared/types";
import { formatMemory } from "@renderer/features/settings/model-size";

/**
 * How one language model sits against this Mac's memory (ADR-0060): the
 * suggested entry says so, an entry made for more memory than the machine
 * has says that, and every other entry says nothing. Both lines are memory
 * facts, never a claim about answer quality. Shared by Settings › Answers
 * and the onboarding Local picker so the two cannot word it differently;
 * `suggestedClassName` lets a surface draw the suggestion as a pill.
 */
export function MemoryFitNote({
  model,
  className,
  suggestedClassName,
}: {
  model: LlmModelState;
  className?: string;
  suggestedClassName?: string;
}) {
  const t = useTranslations();
  const memory = formatMemory(model.machineMemoryBytes);

  if (model.suggested) {
    return (
      <p className={suggestedClassName ?? className}>{t("languageModel.suggested", { memory })}</p>
    );
  }
  if (fitsMachineMemory(model.entry, model.machineMemoryBytes) === false) {
    return (
      <p className={className}>
        {t("languageModel.needsMemory", { needed: `${model.entry.minMemoryGb} GB`, memory })}
      </p>
    );
  }
  return null;
}
