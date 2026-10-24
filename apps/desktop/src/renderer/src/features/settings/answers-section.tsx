import { Lock } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import {
  REASONING_MODES,
  isReasoningMode,
  toReasoningMode,
  type AnswerPreferences,
  type AnswerTier,
  type AnswerVendor,
  type ModelNode,
  type TierNode,
} from "@shared/types";
import { withByokVendor, withLocalAnswers, withRecapMode } from "@renderer/app/answers-edit";
import { useSettings } from "@renderer/app/settings-store";
import { EffortFields } from "@renderer/features/answering/effort-fields";
import { TierCards } from "@renderer/features/answering/tier-cards";
import {
  defaultByokVendor,
  isByokVendor,
  KEYED_VENDORS,
  rememberedByokVendor,
  type AnswersFocus,
  type ByokVendor,
  type KeyedProvider,
} from "@renderer/features/answering/keyed-vendors";
import { useAnsweringTree } from "@renderer/features/answering/use-answering-tree";
import { Select, SelectOption } from "@renderer/ui/select";
import { ApiKeyRow } from "./api-key-row";
import { LanguageModelSection } from "./language-model-section";
import { SettingsCard, SettingsRow } from "./settings-primitives";
import styles from "./answers-section.module.css";

const REASONING_MODE_LABEL = {
  gemini: "settings.reasoningModeGemini",
  openai: "settings.reasoningModeOpenai",
  anthropic: "settings.reasoningModeAnthropic",
  "local-llama": "settings.reasoningModeLocalLlama",
} as const;

/**
 * The recap-engine options. A function, not a component: `Select` reads its
 * direct children to draw the list, so the options must be elements it can
 * see, not a component that renders them.
 */
function reasoningModeOptions(t: (key: MessageKey) => string) {
  return REASONING_MODES.map((mode) => (
    <SelectOption key={mode} value={mode}>
      {t(REASONING_MODE_LABEL[mode])}
    </SelectOption>
  ));
}

export type { AnswersFocus, KeyedProvider };

export interface AnswersSectionProps {
  /** Scrolled into view and focused once, when a link from another screen named it. */
  focus?: AnswersFocus | null;
  /** Told after a key is saved or removed, so the section nav can re-draw its key hint. */
  onKeyChange?: (provider: KeyedProvider, hasKey: boolean) => void;
}

/** The panel a link names, else the one that matches the choice already stored. */
function initialPanel(
  focus: AnswersFocus | null,
  answers: AnswerPreferences,
): { tier: AnswerTier; vendor: ByokVendor } {
  const vendor = rememberedByokVendor(answers) ?? "GEMINI";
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
    void setAnswers(withByokVendor(answers, vendor));
  };

  const chooseTier = (tier: AnswerTier): void => {
    if (tier === "LOCAL") {
      setPanel((current) => ({ ...current, tier: "LOCAL" }));
      void setAnswers(withLocalAnswers(answers, answers.localModelId));
    } else if (tier === "BYOK") {
      chooseVendor(defaultByokVendor(answers, hasKey));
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
  /** The vendor the Own key card speaks about: the chosen or last-used one, else the one open. */
  const cardVendor = rememberedByokVendor(answers) ?? panel.vendor;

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
              {reasoningModeOptions(t)}
              <SelectOption value="cloud" disabled>
                {`${t("answering.tierCloudTitle")} — ${t("common.comingSoon")}`}
              </SelectOption>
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
