import { useTranslations } from "@invisible-assistant/i18n";
import { REASONING_MODES, isReasoningMode } from "@shared/types";
import { useSettings } from "@renderer/app/settings-store";
import { Card } from "@renderer/ui/card";
import { Select } from "@renderer/ui/select";
import { ApiKeyRow } from "./api-key-row";
import { ANTHROPIC_KEY_API, GEMINI_KEY_API, OPENAI_KEY_API } from "./api-key-apis";
import { LanguageModelSection } from "./language-model-section";
import styles from "./settings.module.css";

const REASONING_MODE_LABEL = {
  gemini: "settings.reasoningModeGemini",
  openai: "settings.reasoningModeOpenai",
  anthropic: "settings.reasoningModeAnthropic",
  "local-llama": "settings.reasoningModeLocalLlama",
} as const;

/** A cloud reasoning provider whose key is kept on this device. */
export type KeyedProvider = "gemini" | "openai" | "anthropic";

/** A row inside this section another screen can land on. */
export type AnswersFocus = "geminiKey" | "openaiKey" | "anthropicKey" | "localModel";

export interface AnswersSectionProps {
  /** Scrolled into view and focused once, when a link from another screen named it. */
  focus?: AnswersFocus | null;
  /** Told after a key is saved or removed, so the section nav can re-draw its key hint. */
  onKeyChange?: (provider: KeyedProvider, hasKey: boolean) => void;
}

/** Settings › Answers: which engine answers and recaps, the cloud keys, and the local model. */
export function AnswersSection({ focus = null, onKeyChange }: AnswersSectionProps) {
  const t = useTranslations();
  const { settings, setReasoningMode, setRecapReasoningMode } = useSettings();

  return (
    <>
      {/* docs/execution-plan.md Phase 8; D14: `local-llama` reasoning
        resolves to a real local provider (Phase 11 —
        `main/reasoning/local-provider.ts`), and the
        `<LanguageModelSection>` below is what makes it reachable — but it
        still refuses with a stated reason until a selected model is both
        verified and on disk (Task 7, deferred), because the shipped
        catalog carries no verified entry yet. So this option stays
        selectable rather than disabled: picking it gets an honest
        refusal, not silence — the session-start screen's own
        `local-llama` option (`home-page.tsx`), by contrast, *is* driven
        by real availability, because starting a session is the one place
        a silent, certain-to-refuse choice would cost a person an entire
        call rather than one ask. */}
      <Card
        title={t("settings.reasoningSectionTitle")}
        description={t("settings.reasoningSectionHint")}
      >
        <div className={styles.row}>
          <div>
            <div className={styles.label}>{t("settings.reasoningMode")}</div>
            <p className={styles.hint}>{t("settings.reasoningModeHint")}</p>
          </div>
          <Select
            value={settings.reasoningMode}
            aria-label={t("settings.reasoningMode")}
            onChange={(event) => {
              const next = event.target.value;
              if (isReasoningMode(next)) void setReasoningMode(next);
            }}
          >
            {REASONING_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {t(REASONING_MODE_LABEL[mode])}
              </option>
            ))}
          </Select>
        </div>

        <div className={styles.row}>
          <div>
            <div className={styles.label}>{t("settings.recapReasoningMode")}</div>
            <p className={styles.hint}>{t("settings.recapReasoningModeHint")}</p>
          </div>
          <Select
            value={settings.recapReasoningMode}
            aria-label={t("settings.recapReasoningMode")}
            onChange={(event) => {
              const next = event.target.value;
              if (isReasoningMode(next)) void setRecapReasoningMode(next);
            }}
          >
            {REASONING_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {t(REASONING_MODE_LABEL[mode])}
              </option>
            ))}
          </Select>
        </div>

        <ApiKeyRow
          id="gemini"
          api={GEMINI_KEY_API}
          titleKey="settings.geminiApiKeyTitle"
          hintKey="settings.geminiApiKeyHint"
          focus={focus === "geminiKey"}
          onKeyChange={(hasKey) => onKeyChange?.("gemini", hasKey)}
        />
        <ApiKeyRow
          id="openai"
          api={OPENAI_KEY_API}
          titleKey="settings.openaiApiKeyTitle"
          hintKey="settings.openaiApiKeyHint"
          focus={focus === "openaiKey"}
          onKeyChange={(hasKey) => onKeyChange?.("openai", hasKey)}
        />
        <ApiKeyRow
          id="anthropic"
          api={ANTHROPIC_KEY_API}
          titleKey="settings.anthropicApiKeyTitle"
          hintKey="settings.anthropicApiKeyHint"
          focus={focus === "anthropicKey"}
          onKeyChange={(hasKey) => onKeyChange?.("anthropic", hasKey)}
        />
      </Card>

      <LanguageModelSection />
    </>
  );
}
