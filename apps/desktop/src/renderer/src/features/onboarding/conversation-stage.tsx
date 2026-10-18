import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import type { MeetingDto } from "@shared/types";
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

/** Fixed, illustrative templates (deterministic, no model call). Nothing here is stored or becomes a style entity. */
const TEMPLATES: Record<UseCase, { name: MessageKey; body: MessageKey }> = {
  team: { name: "onboarding.styleDeveloperName", body: "onboarding.styleDeveloperBody" },
  client: { name: "onboarding.styleClientName", body: "onboarding.styleClientBody" },
  interview: { name: "onboarding.styleInterviewName", body: "onboarding.styleInterviewBody" },
  general: { name: "onboarding.styleGeneralName", body: "onboarding.styleGeneralBody" },
};

export interface ConversationStageProps {
  useCase: UseCase | null;
  name: string;
  /** The "How should Yui help in this thread?" text. Kept only while setup is open: no thread field stores it yet. */
  help: string;
  /** The thread `meetings.create` made, once it did. */
  created: MeetingDto | null;
  creating: boolean;
  /** Why the last `meetings.create` failed, if it did. */
  createError: string | null;
  onUseCase: (useCase: UseCase) => void;
  onName: (name: string) => void;
  onHelp: (help: string) => void;
}

/**
 * Stage 3, First conversation, all optional (design "Onboarding v2"). The
 * named conversation becomes a real thread through `meetings.create`; the
 * wizard owns that call. Everything else here is illustrative: the style card
 * comes from a fixed template (no model call) and the thread instruction has
 * no field to be stored in yet. Skipping creates nothing.
 */
export function ConversationStage({
  useCase,
  name,
  help,
  created,
  creating,
  createError,
  onUseCase,
  onName,
  onHelp,
}: ConversationStageProps) {
  const t = useTranslations();
  const [helpOpen, setHelpOpen] = useState(help.trim().length > 0);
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
            disabled={created !== null || creating}
            placeholder={t("onboarding.conversationNamePlaceholder")}
            onChange={(event) => onName(event.target.value)}
          />
        </label>
        <div className={styles.chips} aria-label={t("onboarding.examplesLabel")} role="group">
          {EXAMPLE_NAMES[effective].map((key) => (
            <button
              key={key}
              type="button"
              className={styles.chip}
              data-size="small"
              disabled={created !== null || creating}
              onClick={() => onName(t(key))}
            >
              {t(key)}
            </button>
          ))}
        </div>
        <p className={styles.note}>{t("onboarding.conversationNameNote")}</p>
        {created && (
          <p className={styles.created} role="status" data-testid="setup-thread-created">
            <Check size={14} aria-hidden="true" />
            {t("onboarding.threadCreated", { name: created.name })}
          </p>
        )}
        {createError && (
          <p className={styles.warn} role="alert">
            {createError}
          </p>
        )}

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
            rows={3}
            aria-label={t("onboarding.helpLabel")}
            value={help}
            placeholder={t("onboarding.helpPlaceholder")}
            onChange={(event) => onHelp(event.target.value)}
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
        <p className={styles.styleBody}>{t(template.body)}</p>
        <p className={styles.note}>{t("onboarding.styleNote")}</p>
      </aside>
    </div>
  );
}
