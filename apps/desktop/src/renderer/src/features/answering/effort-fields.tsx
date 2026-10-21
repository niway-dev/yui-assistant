import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import { effortFor, type AnswerPreferences, type EffortLevel, type ModelNode } from "@shared/types";
import { Select } from "@renderer/ui/select";
import { SettingsFootnote } from "@renderer/features/settings/settings-primitives";
import styles from "./effort-fields.module.css";

const EFFORT_LABEL: Record<EffortLevel, MessageKey> = {
  low: "answering.effortLow",
  medium: "answering.effortMedium",
  high: "answering.effortHigh",
};

const KINDS = [
  { kind: "shortAnswer", labelKey: "answering.effortShortAnswers" },
  { kind: "explanation", labelKey: "answering.effortExplanations" },
] as const;

export interface EffortFieldsProps {
  /** The model that will answer; `null` when none has options (a local model). */
  model: ModelNode | null;
  value: AnswerPreferences["options"];
  /** Absent while the choice is not offered yet: the selects are then drawn disabled. */
  onChange?: (options: AnswerPreferences["options"]) => void;
}

/** How hard the model thinks for short answers and for explanations. */
export function EffortFields({ model, value, onChange }: EffortFieldsProps) {
  const t = useTranslations();
  const descriptor = model?.options.find((option) => option.id === "effort");
  if (model === null || descriptor === undefined) {
    return (
      <div data-testid="effort-fields">
        <SettingsFootnote>{t("answering.effortNotAdjustable")}</SettingsFootnote>
      </div>
    );
  }
  const preferences = { options: value } as AnswerPreferences;
  return (
    <div className={styles.fields} data-testid="effort-fields">
      <SettingsFootnote>{t("answering.effortIntro")}</SettingsFootnote>
      {KINDS.map(({ kind, labelKey }) => (
        <label key={kind} className={styles.field}>
          <span className={styles.label}>
            {t(labelKey)}
            {onChange === undefined && (
              <span className={styles.soon}>{t("common.comingSoon")}</span>
            )}
          </span>
          <Select
            aria-label={t(labelKey)}
            // Always set once the descriptor has choices; `""` only guards the type.
            value={effortFor(preferences, kind, model) ?? ""}
            disabled={onChange === undefined}
            onChange={(event) => {
              const effort = event.target.value as EffortLevel;
              onChange?.({ ...value, [kind]: { effort } });
            }}
          >
            {descriptor.choices.map((choice) => (
              <option key={choice} value={choice}>
                {t(EFFORT_LABEL[choice])}
              </option>
            ))}
          </Select>
        </label>
      ))}
    </div>
  );
}
