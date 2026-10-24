import { Lock } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import {
  type AnswerPreferences,
  type AnswerTier,
  type AnswerVendor,
  type ModelNode,
  type TierNode,
} from "@shared/types";
import {
  recapChoiceOf,
  withByokVendor,
  withLocalAnswers,
  withRecapFollowingAnswers,
  withRecapMode,
} from "@renderer/app/answers-edit";
import { useSettings } from "@renderer/app/settings-store";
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
import { vendorNode } from "@renderer/features/answering/tree-lookup";
import { useAnsweringTree } from "@renderer/features/answering/use-answering-tree";
import { useProfiles } from "@renderer/features/profiles/use-profiles";
import { Segmented } from "@renderer/ui/segmented";
import { Select } from "@renderer/ui/select";
import { ApiKeyRow } from "./api-key-row";
import { LanguageModelSection } from "./language-model-section";
import { SettingsCard, SettingsRow } from "./settings-primitives";
import styles from "./answers-section.module.css";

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

/** Settings › Answers: where answers run, only that choice's details, and where recaps run. */
export function AnswersSection({ focus = null, onKeyChange }: AnswersSectionProps) {
  const t = useTranslations();
  const locale = useLocale();
  const { settings, setAnswers } = useSettings();
  const tree = useAnsweringTree();
  const { profiles } = useProfiles();
  const answers = settings.answers;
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

  // Recaps: follow the answers, or run on this Mac. A cloud recap stored by an
  // earlier build that differs from the answers fits neither, and is named.
  const recapChoice = recapChoiceOf(answers);
  const recapOptions = [
    { value: "same" as const, label: t("settings.recapSame") },
    { value: "local" as const, label: t("settings.recapLocal") },
  ];
  const recapHint = (): string => {
    if (recapChoice === "same") return t("settings.recapSameHint");
    if (recapChoice === "local") return t("settings.recapLocalHint");
    const recap = answers.recap;
    const engine =
      recap === undefined
        ? ""
        : (t(vendorNode(tree, recap.vendor)?.labelKey as MessageKey) ?? recap.vendor);
    return t("settings.recapOtherHint", { engine });
  };
  const chooseRecap = (choice: "same" | "local"): void => {
    void setAnswers(
      choice === "same"
        ? withRecapFollowingAnswers(answers)
        : withRecapMode(answers, "local-llama"),
    );
  };

  // The profiles that always answer on this Mac, named, so the rule is concrete.
  const confidentialNote = useMemo(() => {
    const names = profiles.filter((profile) => profile.confidential).map((profile) => profile.name);
    if (names.length === 0) return t("settings.confidentialLocalNote");
    if (names.length === 1) return t("settings.confidentialProfileNoteOne", { name: names[0] });
    const list = new Intl.ListFormat(locale, { type: "conjunction" }).format(names);
    return t("settings.confidentialProfileNoteMany", { names: list });
  }, [profiles, locale, t]);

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
          <div className={styles.selects}>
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
            <label className={styles.modelField}>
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
          </div>
          {/* Remounting on a provider switch resets the draft and the test verdict. */}
          <ApiKeyRow
            key={keyed.id}
            id={keyed.id}
            api={keyed.api}
            titleKey={keyed.titleKey}
            hintKey={keyed.hintKey}
            keyPrefix={keyed.keyPrefix}
            focus={focus === keyed.focus}
            onKeyChange={(stored) => keyChanged(keyed.id, stored)}
          />
        </div>
      )}

      <SettingsCard>
        <SettingsRow
          title={t("settings.recapTitle")}
          description={recapHint()}
          control={
            <Segmented
              options={recapOptions}
              value={recapChoice}
              onChange={chooseRecap}
              aria-label={t("settings.recapTitle")}
            />
          }
        />
        <div className={styles.lock} data-testid="confidential-note">
          <Lock size={14} aria-hidden="true" className={styles.lockIcon} />
          {confidentialNote}
        </div>
      </SettingsCard>
    </>
  );
}
