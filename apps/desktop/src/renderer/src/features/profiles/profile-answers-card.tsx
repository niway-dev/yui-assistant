import { Lock } from "lucide-react";
import { useTranslations } from "@invisible-assistant/i18n";
import { llmCatalogEntry } from "@shared/types";
import { useSettings } from "@renderer/app/settings-store";
import { Segmented } from "@renderer/ui/segmented";
import { TextField } from "@renderer/ui/text-field";
import {
  SettingsCard,
  SettingsRow,
  StatusPill,
  Switch,
} from "@renderer/features/settings/settings-primitives";
import styles from "./profile-answers-card.module.css";

export interface ProfileAnswersCardProps {
  model: string | undefined;
  confidential: boolean;
  disabled?: boolean;
  onModelChange: (model: string | undefined) => void;
  onConfidentialChange: (confidential: boolean) => void;
  onFlush?: () => void;
}

type AnswersChoice = "same" | "local";

const NOTE_ID = "profile-answers-model-note";

/** The segmented value a stored override stands for: none, a local catalog id, or neither (a cloud id or a typo). */
function choiceFor(model: string | undefined): AnswersChoice | null {
  const trimmed = model?.trim();
  if (!trimmed) return "same";
  return llmCatalogEntry(trimmed) !== null ? "local" : null;
}

/**
 * Whether a model override looks like a mistyped local reasoning-model id.
 * Deliberately conservative: it must never flag a legitimate cloud id as
 * wrong. There is no closed catalog of cloud model ids in this app to check
 * against (unlike `LLM_CATALOG`, which is closed and versioned), so a value
 * starting with a provider's conventional prefix (`gemini-*`, `gpt-*`,
 * `claude-*`) is treated as an ordinary cloud id and never flagged. Only a
 * value that both fails to resolve as a local catalog entry and does not look
 * like a cloud id gets the note, which is the shape of a genuine local-id typo.
 */
function looksLikeAnUnresolvedLocalModelTypo(model: string | undefined): boolean {
  const trimmed = model?.trim();
  if (!trimmed) return false;
  if (/^(gemini|gpt-|claude-)/i.test(trimmed)) return false;
  return llmCatalogEntry(trimmed) === null;
}

/** "Answers for this profile" + "Keep on this Mac": the profile's model override and confidential flag. */
export function ProfileAnswersCard({
  model,
  confidential,
  disabled = false,
  onModelChange,
  onConfidentialChange,
  onFlush,
}: ProfileAnswersCardProps) {
  const t = useTranslations();
  const { settings } = useSettings();
  const choice = choiceFor(model);
  const showTypoNote = looksLikeAnUnresolvedLocalModelTypo(model);

  const description = confidential
    ? t("profiles.answersLockedWhy")
    : choice === "same"
      ? t("profiles.answersFollow")
      : choice === "local"
        ? t("profiles.answersLocalWhy")
        : t("profiles.answersCloudWhy", { model: model?.trim() ?? "" });

  return (
    <SettingsCard data-testid="profile-answers-card">
      <SettingsRow
        title={t("profiles.answersTitle")}
        description={description}
        control={
          <div className={styles.control}>
            <Segmented<AnswersChoice>
              aria-label={t("profiles.answersTitle")}
              value={choice}
              disabled={disabled || confidential}
              options={[
                { value: "same", label: t("profiles.answersSame") },
                { value: "local", label: t("profiles.answersLocal") },
              ]}
              onChange={(next) => {
                onModelChange(next === "same" ? undefined : settings.answers.localModelId);
                onFlush?.();
              }}
            />
          </div>
        }
      />
      <SettingsRow
        title={t("profiles.answersOverride")}
        description={t("profiles.answersOverrideWhy")}
        control={
          <div className={styles.control}>
            <TextField
              aria-label={t("profiles.answersOverride")}
              value={model ?? ""}
              placeholder={t("profiles.modelPlaceholder")}
              disabled={disabled}
              onChange={(event) => onModelChange(event.target.value || undefined)}
              onBlur={() => onFlush?.()}
              aria-describedby={showTypoNote ? NOTE_ID : undefined}
            />
          </div>
        }
      />
      {showTypoNote && (
        <p id={NOTE_ID} className={styles.note}>
          {t("profiles.modelUnknownLocalId")}
        </p>
      )}
      <SettingsRow
        title={
          <span className={styles.pillContent}>
            {t("profiles.keepLocal")}
            {confidential && (
              <StatusPill tone="ok">
                <span className={styles.pillContent}>
                  <Lock size={10} aria-hidden="true" />
                  {t("profiles.restricted")}
                </span>
              </StatusPill>
            )}
          </span>
        }
        description={t("profiles.keepLocalWhy")}
        control={
          <Switch
            label={t("profiles.keepLocal")}
            checked={confidential}
            disabled={disabled}
            onCheckedChange={(checked) => {
              onConfidentialChange(checked);
              onFlush?.();
            }}
          />
        }
      />
    </SettingsCard>
  );
}
