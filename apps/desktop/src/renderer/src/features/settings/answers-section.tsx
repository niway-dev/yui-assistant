import { Lock } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import {
  BYOK_MODEL_ID_BY_VENDOR,
  REASONING_MODES,
  isReasoningMode,
  toReasoningMode,
  type AnswerPreferences,
  type AnswerTier,
  type AnswerVendor,
  type ModelNode,
  type ReasoningMode,
  type TierNode,
} from "@shared/types";
import { withRecapMode } from "@renderer/app/answers-edit";
import { useSettings } from "@renderer/app/settings-store";
import { EffortFields } from "@renderer/features/answering/effort-fields";
import { TierCards } from "@renderer/features/answering/tier-cards";
import { useAnsweringTree } from "@renderer/features/answering/use-answering-tree";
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

type ByokVendor = Extract<AnswerVendor, "GEMINI" | "OPENAI" | "ANTHROPIC">;

/** What each Own key provider needs to draw its key row, keyed by registry vendor. */
const KEYED_VENDORS: Record<
  ByokVendor,
  {
    id: KeyedProvider;
    api: ApiKeyApi;
    titleKey: MessageKey;
    hintKey: MessageKey;
    focus: AnswersFocus;
  }
> = {
  GEMINI: {
    id: "gemini",
    api: GEMINI_KEY_API,
    titleKey: "settings.geminiApiKeyTitle",
    hintKey: "settings.geminiApiKeyHint",
    focus: "geminiKey",
  },
  OPENAI: {
    id: "openai",
    api: OPENAI_KEY_API,
    titleKey: "settings.openaiApiKeyTitle",
    hintKey: "settings.openaiApiKeyHint",
    focus: "openaiKey",
  },
  ANTHROPIC: {
    id: "anthropic",
    api: ANTHROPIC_KEY_API,
    titleKey: "settings.anthropicApiKeyTitle",
    hintKey: "settings.anthropicApiKeyHint",
    focus: "anthropicKey",
  },
};

function isByokVendor(vendor: AnswerVendor): vendor is ByokVendor {
  return vendor in KEYED_VENDORS;
}

/** The panel a link names, else the one that matches the choice already stored. */
function initialPanel(
  focus: AnswersFocus | null,
  answers: AnswerPreferences,
): { tier: AnswerTier; vendor: ByokVendor } {
  const vendor = isByokVendor(answers.vendor) ? answers.vendor : "GEMINI";
  if (focus === "localModel") return { tier: "LOCAL", vendor };
  const linked = (Object.keys(KEYED_VENDORS) as ByokVendor[]).find(
    (candidate) => KEYED_VENDORS[candidate].focus === focus,
  );
  if (linked !== undefined) return { tier: "BYOK", vendor: linked };
  return { tier: answers.tier === "BYOK" ? "BYOK" : "LOCAL", vendor };
}

/** Settings › Answers: where answers run, only that choice's details, and which engine recaps. */
export function AnswersSection({ focus = null, onKeyChange }: AnswersSectionProps) {
  const t = useTranslations();
  const { settings, setAnswers } = useSettings();
  const tree = useAnsweringTree();
  const answers = settings.answers;
  const recapMode = toReasoningMode(answers.recap ?? answers);
  /** Whether each provider has a stored key; absent until its answer arrives. */
  const [hasKey, setHasKey] = useState<Partial<Record<KeyedProvider, boolean>>>({});
  /**
   * The tier and vendor whose details are open. They follow every choice made
   * here, and start on the ones a link from another screen named, so a link
   * never writes a setting by itself.
   */
  const [panel, setPanel] = useState(() => initialPanel(focus, answers));

  useEffect(() => {
    for (const vendor of Object.values(KEYED_VENDORS)) {
      void vendor.api
        .hasKey()
        .then((stored) => setHasKey((current) => ({ ...current, [vendor.id]: stored })));
    }
  }, []);

  const keyChanged = useCallback(
    (provider: KeyedProvider, stored: boolean) => {
      setHasKey((current) => ({ ...current, [provider]: stored }));
      onKeyChange?.(provider, stored);
    },
    [onKeyChange],
  );

  const chooseVendor = (vendor: ByokVendor): void => {
    setPanel({ tier: "BYOK", vendor });
    void setAnswers({
      ...answers,
      tier: "BYOK",
      vendor,
      modelId: BYOK_MODEL_ID_BY_VENDOR[vendor],
    });
  };

  const chooseTier = (tier: AnswerTier): void => {
    if (tier === "LOCAL") {
      setPanel((current) => ({ ...current, tier: "LOCAL" }));
      void setAnswers({
        ...answers,
        tier: "LOCAL",
        vendor: "LLAMA_CPP",
        modelId: answers.localModelId,
      });
    } else if (tier === "BYOK") {
      const stored = isByokVendor(answers.vendor) ? answers.vendor : undefined;
      const withKey = (Object.keys(KEYED_VENDORS) as ByokVendor[]).find(
        (vendor) => hasKey[KEYED_VENDORS[vendor].id],
      );
      chooseVendor(stored ?? withKey ?? "GEMINI");
    }
  };

  const byokTier = tree.tiers.find((tier) => tier.id === "BYOK");
  const byokVendors = (byokTier?.vendors ?? []).filter((vendor) => isByokVendor(vendor.id));
  const panelVendor = byokVendors.find((vendor) => vendor.id === panel.vendor);
  const panelModel: ModelNode | undefined =
    panelVendor === undefined || panelVendor.models === "catalog"
      ? undefined
      : panelVendor.models[0];
  const keyed = KEYED_VENDORS[panel.vendor];
  /** The vendor the Own key card speaks about: the stored one, else the one open. */
  const cardVendor = isByokVendor(answers.vendor) ? answers.vendor : panel.vendor;

  const statusLine = (tier: TierNode): string => {
    if (tier.id === "LOCAL") return answers.localModelId;
    if (tier.id === "CLOUD") return t("common.comingSoon");
    const vendor = byokVendors.find((candidate) => candidate.id === cardVendor);
    const name = vendor === undefined ? cardVendor : t(vendor.labelKey as MessageKey);
    const stored = hasKey[KEYED_VENDORS[cardVendor].id];
    if (stored === undefined) return name;
    return t(stored ? "answering.keySaved" : "answering.keyMissing", { provider: name });
  };

  return (
    <>
      <TierCards
        tree={tree}
        value={answers.tier}
        onChange={chooseTier}
        statusLine={statusLine}
        variant="settings"
      />

      {panel.tier === "LOCAL" ? (
        <LanguageModelSection focus={focus === "localModel"} />
      ) : (
        <div className={styles.keyPanel} data-testid="own-key-panel">
          <label className={styles.providerField}>
            {t("answering.vendorLabel")}
            <Select
              value={panel.vendor}
              aria-label={t("answering.vendorLabel")}
              onChange={(event) => {
                const next = event.target.value as AnswerVendor;
                if (isByokVendor(next)) chooseVendor(next);
              }}
            >
              {byokVendors.map((vendor) => (
                <option key={vendor.id} value={vendor.id}>
                  {t(vendor.labelKey as MessageKey)}
                </option>
              ))}
            </Select>
          </label>
          <label className={styles.providerField}>
            {t("answering.modelLabel")}
            <Select
              value={panelModel?.id ?? ""}
              aria-label={t("answering.modelLabel")}
              disabled
              onChange={() => undefined}
            >
              {panelModel !== undefined && <option value={panelModel.id}>{panelModel.id}</option>}
            </Select>
          </label>
          {/* Remounting on a provider switch resets the draft and the test verdict. */}
          <ApiKeyRow
            key={keyed.id}
            id={keyed.id}
            api={keyed.api}
            titleKey={keyed.titleKey}
            hintKey={keyed.hintKey}
            focus={focus === keyed.focus}
            onKeyChange={(stored) => keyChanged(keyed.id, stored)}
          />
        </div>
      )}

      <EffortFields
        model={panel.tier === "BYOK" ? (panelModel ?? null) : null}
        value={answers.options}
      />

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
                if (isReasoningMode(next)) void setAnswers(withRecapMode(answers, next));
              }}
            >
              {REASONING_MODES.map((mode) => (
                <ReasoningModeOption key={mode} mode={mode} />
              ))}
              <option value="cloud" disabled>
                {`${t("answering.tierCloudTitle")} — ${t("common.comingSoon")}`}
              </option>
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
