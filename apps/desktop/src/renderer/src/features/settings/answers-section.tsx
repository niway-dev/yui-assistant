import { Lock } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import {
  REASONING_MODES,
  isReasoningMode,
  toReasoningMode,
  type ReasoningMode,
} from "@shared/types";
import { localModelOf, withReasoningMode, withRecapMode } from "@renderer/app/answers-edit";
import { useSettings } from "@renderer/app/settings-store";
import { Select } from "@renderer/ui/select";
import { ApiKeyRow, type ApiKeyApi } from "./api-key-row";
import { ANTHROPIC_KEY_API, GEMINI_KEY_API, OPENAI_KEY_API } from "./api-key-apis";
import { LanguageModelSection } from "./language-model-section";
import { SettingsCard, SettingsRow } from "./settings-primitives";
import styles from "./answers-section.module.css";

const REASONING_MODE_LABEL = {
  gemini: "settings.reasoningModeGemini",
  openai: "settings.reasoningModeOpenai",
  anthropic: "settings.reasoningModeAnthropic",
  "local-llama": "settings.reasoningModeLocalLlama",
} as const;

function ReasoningModeOption({ mode }: { mode: ReasoningMode }) {
  const t = useTranslations();
  return <option value={mode}>{t(REASONING_MODE_LABEL[mode])}</option>;
}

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

/**
 * The key providers, in the order "Own key" falls back to. The product names
 * are proper nouns, not translated copy.
 */
const KEYED_PROVIDERS: readonly {
  id: KeyedProvider;
  name: string;
  api: ApiKeyApi;
  titleKey:
    | "settings.geminiApiKeyTitle"
    | "settings.openaiApiKeyTitle"
    | "settings.anthropicApiKeyTitle";
  hintKey:
    | "settings.geminiApiKeyHint"
    | "settings.openaiApiKeyHint"
    | "settings.anthropicApiKeyHint";
  focus: AnswersFocus;
}[] = [
  {
    id: "gemini",
    name: "Gemini",
    api: GEMINI_KEY_API,
    titleKey: "settings.geminiApiKeyTitle",
    hintKey: "settings.geminiApiKeyHint",
    focus: "geminiKey",
  },
  {
    id: "openai",
    name: "OpenAI",
    api: OPENAI_KEY_API,
    titleKey: "settings.openaiApiKeyTitle",
    hintKey: "settings.openaiApiKeyHint",
    focus: "openaiKey",
  },
  {
    id: "anthropic",
    name: "Anthropic",
    api: ANTHROPIC_KEY_API,
    titleKey: "settings.anthropicApiKeyTitle",
    hintKey: "settings.anthropicApiKeyHint",
    focus: "anthropicKey",
  },
];

function isKeyed(mode: ReasoningMode): mode is KeyedProvider {
  return mode !== "local-llama";
}

/**
 * The provider "Own key" lands on: the one already chosen if it is a key
 * provider, else the first that has a key saved, else Gemini (the default).
 */
export function providerForOwnKey(
  current: ReasoningMode,
  hasKey: Partial<Record<KeyedProvider, boolean>>,
): KeyedProvider {
  if (isKeyed(current)) return current;
  return KEYED_PROVIDERS.find((provider) => hasKey[provider.id])?.id ?? "gemini";
}

/** The panel a link names, else the one that matches the engine already chosen. */
function initialPanel(focus: AnswersFocus | null, mode: ReasoningMode): ReasoningMode {
  if (focus === "localModel") return "local-llama";
  const linked = KEYED_PROVIDERS.find((provider) => provider.focus === focus);
  return linked?.id ?? mode;
}

/** Settings › Answers: which engine answers, only that engine's details, and which engine recaps. */
export function AnswersSection({ focus = null, onKeyChange }: AnswersSectionProps) {
  const t = useTranslations();
  const { settings, setAnswers } = useSettings();
  const mode = toReasoningMode(settings.answers);
  const recapMode = toReasoningMode(settings.answers.recap ?? settings.answers);
  /** Whether each provider has a stored key; absent until its answer arrives. */
  const [hasKey, setHasKey] = useState<Partial<Record<KeyedProvider, boolean>>>({});
  /**
   * The engine whose details are open. It follows every choice made here, and
   * starts on the one a link from another screen named, so a link never writes
   * a setting by itself.
   */
  const [panel, setPanel] = useState<ReasoningMode>(() => initialPanel(focus, mode));

  useEffect(() => {
    for (const provider of KEYED_PROVIDERS) {
      void provider.api
        .hasKey()
        .then((stored) => setHasKey((current) => ({ ...current, [provider.id]: stored })));
    }
  }, []);

  const keyChanged = useCallback(
    (provider: KeyedProvider, stored: boolean) => {
      setHasKey((current) => ({ ...current, [provider]: stored }));
      onKeyChange?.(provider, stored);
    },
    [onKeyChange],
  );

  const choose = (next: ReasoningMode): void => {
    setPanel(next);
    void setAnswers(withReasoningMode(settings.answers, next));
  };

  const ownKeyProvider = providerForOwnKey(mode, hasKey);
  const panelProvider = isKeyed(panel)
    ? KEYED_PROVIDERS.find((provider) => provider.id === panel)!
    : null;
  const keyActive = isKeyed(mode);
  const activeProvider = KEYED_PROVIDERS.find((provider) => provider.id === ownKeyProvider)!;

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
        call rather than one ask.

        There is no Yui Cloud card: `REASONING_MODES` has no cloud mode, so
        the engines drawn are exactly the ones that exist — This Mac
        (`local-llama`) and Own key (`gemini` | `openai` | `anthropic`). */}
      <div
        className={styles.engines}
        role="radiogroup"
        aria-label={t("settings.answersEngineLabel")}
      >
        <button
          type="button"
          role="radio"
          aria-checked={mode === "local-llama"}
          className={styles.engine}
          data-testid="engine-local-llama"
          onClick={() => choose("local-llama")}
        >
          <div className={styles.engineHead}>
            <span className={styles.dot} aria-hidden="true" />
            {t("settings.engineLocalTitle")}
          </div>
          <div className={styles.engineDescription}>{t("settings.engineLocalDescription")}</div>
          <div className={styles.engineStatus}>{localModelOf(settings.answers)}</div>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={keyActive}
          className={styles.engine}
          data-testid="engine-own-key"
          onClick={() => choose(ownKeyProvider)}
        >
          <div className={styles.engineHead}>
            <span className={styles.dot} aria-hidden="true" />
            {t("settings.engineKeyTitle")}
          </div>
          <div className={styles.engineDescription}>{t("settings.engineKeyDescription")}</div>
          <div className={styles.engineStatus}>
            {hasKey[activeProvider.id] === undefined
              ? activeProvider.name
              : t(
                  hasKey[activeProvider.id]
                    ? "settings.engineKeySaved"
                    : "settings.engineKeyMissing",
                  {
                    provider: activeProvider.name,
                  },
                )}
          </div>
        </button>
      </div>

      {panelProvider === null ? (
        <LanguageModelSection focus={focus === "localModel"} />
      ) : (
        <div className={styles.keyPanel} data-testid="own-key-panel">
          <label className={styles.providerField}>
            {t("settings.keyProviderLabel")}
            <Select
              value={panelProvider.id}
              aria-label={t("settings.keyProviderLabel")}
              onChange={(event) => {
                const next = event.target.value;
                if (isReasoningMode(next)) choose(next);
              }}
            >
              {KEYED_PROVIDERS.map((provider) => (
                <option key={provider.id} value={provider.id}>
                  {provider.name}
                </option>
              ))}
            </Select>
          </label>
          {/* Remounting on a provider switch resets the draft and the test verdict. */}
          <ApiKeyRow
            key={panelProvider.id}
            id={panelProvider.id}
            api={panelProvider.api}
            titleKey={panelProvider.titleKey}
            hintKey={panelProvider.hintKey}
            focus={focus === panelProvider.focus}
            onKeyChange={(stored) => keyChanged(panelProvider.id, stored)}
          />
        </div>
      )}

      <SettingsCard>
        <SettingsRow
          title={t("settings.recapReasoningMode")}
          description={t("settings.recapReasoningModeHint")}
          control={
            <Select
              value={recapMode}
              aria-label={t("settings.recapReasoningMode")}
              onChange={(event) => {
                const next = event.target.value;
                if (isReasoningMode(next)) void setAnswers(withRecapMode(settings.answers, next));
              }}
            >
              {REASONING_MODES.map((mode) => (
                <ReasoningModeOption key={mode} mode={mode} />
              ))}
            </Select>
          }
        />
        <div className={styles.lock} data-testid="confidential-note">
          <Lock size={14} aria-hidden="true" className={styles.lockIcon} />
          {t("settings.confidentialLocalNote")}
        </div>
      </SettingsCard>
    </>
  );
}
