import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import { Button } from "@renderer/ui/button";
import { TextField } from "@renderer/ui/text-field";
import styles from "./setup-wizard.module.css";

/** What the person says Yui will mostly help with. It only picks examples and a template; it decides nothing else. */
export const USE_CASES = ["team", "client", "interview", "general"] as const;
export type UseCase = (typeof USE_CASES)[number];

const USE_CASE_LABEL: Record<UseCase, MessageKey> = {
  team: "onboarding.useCaseTeam",
  client: "onboarding.useCaseClient",
  interview: "onboarding.useCaseInterview",
  general: "onboarding.useCaseGeneral",
};

const EXAMPLE_NAMES: Record<UseCase, readonly MessageKey[]> = {
  team: ["onboarding.exampleTeam1", "onboarding.exampleTeam2", "onboarding.exampleTeam3"],
  client: ["onboarding.exampleClient1", "onboarding.exampleClient2", "onboarding.exampleClient3"],
  interview: [
    "onboarding.exampleInterview1",
    "onboarding.exampleInterview2",
    "onboarding.exampleInterview3",
  ],
  general: [
    "onboarding.exampleGeneral1",
    "onboarding.exampleGeneral2",
    "onboarding.exampleGeneral3",
  ],
};

/**
 * Fixed, illustrative templates (brief §11.6: deterministic, no model call).
 * "Use this" copies one into the profile's instructions, where it stays
 * editable; nothing here becomes a shared style entity.
 */
const TEMPLATES: Record<UseCase, { name: MessageKey; body: MessageKey }> = {
  team: { name: "onboarding.styleDeveloperName", body: "onboarding.styleDeveloperBody" },
  client: { name: "onboarding.styleClientName", body: "onboarding.styleClientBody" },
  interview: { name: "onboarding.styleInterviewName", body: "onboarding.styleInterviewBody" },
  general: { name: "onboarding.styleGeneralName", body: "onboarding.styleGeneralBody" },
};

export interface ConversationStageProps {
  useCase: UseCase | null;
  name: string;
  instructions: string;
  onUseCase: (useCase: UseCase) => void;
  onName: (name: string) => void;
  onInstructions: (instructions: string) => void;
}

/**
 * Stage 3, First conversation (brief §11.6), all optional. The named
 * conversation becomes the first *profile* — the entity the app has today;
 * there is no thread entity yet. Skipping creates nothing: no profile, no
 * sample history.
 */
export function ConversationStage({
  useCase,
  name,
  instructions,
  onUseCase,
  onName,
  onInstructions,
}: ConversationStageProps) {
  const t = useTranslations();
  const [helpOpen, setHelpOpen] = useState(instructions.trim().length > 0);
  const effective = useCase ?? "general";
  const template = TEMPLATES[effective];

  return (
    <div className={styles.columns}>
      <div className={styles.form}>
        <fieldset className={styles.fieldset}>
          <legend className={styles.fieldLabel}>{t("onboarding.useCaseLabel")}</legend>
          <div className={styles.chips}>
            {USE_CASES.map((candidate) => (
              <button
                key={candidate}
                type="button"
                className={styles.chip}
                aria-pressed={useCase === candidate}
                onClick={() => onUseCase(candidate)}
              >
                {t(USE_CASE_LABEL[candidate])}
              </button>
            ))}
          </div>
          <p className={styles.note}>{t("onboarding.useCaseNote")}</p>
        </fieldset>

        <label className={styles.field}>
          <span className={styles.fieldLabel}>{t("onboarding.conversationNameLabel")}</span>
          <TextField
            value={name}
            placeholder={t("onboarding.conversationNamePlaceholder")}
            onChange={(event) => onName(event.target.value)}
          />
        </label>
        <p className={styles.note}>{t("onboarding.conversationNameNote")}</p>
        <div className={styles.chips} aria-label={t("onboarding.examplesLabel")} role="group">
          {EXAMPLE_NAMES[effective].map((key) => (
            <button
              key={key}
              type="button"
              className={styles.chip}
              data-size="small"
              onClick={() => onName(t(key))}
            >
              {t(key)}
            </button>
          ))}
        </div>

        <button
          type="button"
          className={styles.disclosure}
          aria-expanded={helpOpen}
          onClick={() => setHelpOpen((open) => !open)}
        >
          <ChevronDown size={14} aria-hidden="true" data-open={helpOpen} />
          {t("onboarding.helpToggle")}
          <span className={styles.optional}>{` · ${t("onboarding.optional")}`}</span>
        </button>
        {helpOpen && (
          <textarea
            className={styles.textarea}
            rows={4}
            aria-label={t("onboarding.helpLabel")}
            value={instructions}
            placeholder={t("onboarding.helpPlaceholder")}
            onChange={(event) => onInstructions(event.target.value)}
          />
        )}
        {helpOpen && <p className={styles.note}>{t("onboarding.helpNote")}</p>}
      </div>

      <aside className={styles.styleCard} data-testid="setup-style-card">
        <div className={styles.styleHead}>
          <span className={styles.fieldLabel}>{t("onboarding.styleCardTitle")}</span>
          <span className={styles.illustrative}>{t("onboarding.styleIllustrative")}</span>
        </div>
        <div className={styles.itemTitle}>{t(template.name)}</div>
        <p className={styles.itemNote}>{t(template.body)}</p>
        <p className={styles.note}>{t("onboarding.styleNote")}</p>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            onInstructions(t(template.body));
            setHelpOpen(true);
          }}
        >
          {t("onboarding.styleUse")}
        </Button>
      </aside>
    </div>
  );
}
