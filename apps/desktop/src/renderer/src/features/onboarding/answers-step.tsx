import { Lock } from "lucide-react";
import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import {
  isRunnable,
  type AnswerPreferences,
  type AnswerTier,
  type AnswerVendor,
  type ModelNode,
  type TierNode,
} from "@shared/types";
import { EffortFields } from "@renderer/features/answering/effort-fields";
import {
  isByokVendor,
  KEYED_VENDORS,
  rememberedByokVendor,
  type ByokVendor,
} from "@renderer/features/answering/keyed-vendors";
import { TierCards } from "@renderer/features/answering/tier-cards";
import { vendorNode } from "@renderer/features/answering/tree-lookup";
import { useAnsweringTree } from "@renderer/features/answering/use-answering-tree";
import { LlmDownloadPanel } from "@renderer/features/models/llm-download-panel";
import { MemoryFitNote } from "@renderer/features/models/memory-fit-note";
import { useLlmDownloads } from "@renderer/features/models/use-llm-downloads";
import { ApiKeyRow } from "@renderer/features/settings/api-key-row";
import { formatModelSize } from "@renderer/features/settings/model-size";
import { Select } from "@renderer/ui/select";
import styles from "./setup-wizard.module.css";

const TIER_LABEL = {
  low: "languageModel.tierLow",
  medium: "languageModel.tierMedium",
  high: "languageModel.tierHigh",
} as const;

/**
 * Stage 1, Answers: the same three tier cards Settings draws (`TierCards`),
 * then the chosen tier's details, then the effort fields. Cloud is drawn
 * disabled while the tree says it is coming soon; Local and Own key keep the
 * real flows they always had (the local model download, the provider key
 * stored through the credentials API). Everything is a draft until setup ends.
 */
export function AnswersStep({
  answers,
  keySaved,
  onTier,
  onVendor,
  onLocalModel,
  onKeyChange,
}: {
  answers: AnswerPreferences;
  /** The chosen Own key vendor's stored key, read live; `null` while it is read. */
  keySaved: boolean | null;
  onTier: (tier: AnswerTier) => void;
  onVendor: (vendor: ByokVendor) => void;
  onLocalModel: (modelId: string) => void;
  /** Told after the key row saves or removes a key, so the wizard re-reads it. */
  onKeyChange: (hasKey: boolean) => void;
}) {
  const t = useTranslations();
  const tree = useAnsweringTree();
  const byokVendors = (tree.tiers.find((tier) => tier.id === "BYOK")?.vendors ?? []).filter(
    (vendor) => isByokVendor(vendor.id),
  );
  const vendorId: ByokVendor = rememberedByokVendor(answers) ?? "GEMINI";
  const vendor = vendorNode(tree, vendorId);
  const vendorName = vendor === undefined ? vendorId : t(vendor.labelKey as MessageKey);
  const model: ModelNode | undefined =
    vendor === undefined || vendor.models === "catalog" ? undefined : vendor.models[0];
  const keyed = KEYED_VENDORS[vendorId];

  const statusLine = (tier: TierNode): string => {
    if (tier.id === "LOCAL") return answers.localModelId;
    if (tier.id === "CLOUD") return t("common.comingSoon");
    if (keySaved === null) return vendorName;
    return t(keySaved ? "answering.keySaved" : "answering.keyMissing", { provider: vendorName });
  };

  return (
    <>
      <TierCards
        tree={tree}
        value={answers.tier}
        onChange={onTier}
        statusLine={statusLine}
        variant="onboarding"
      />

      {answers.tier === "LOCAL" && (
        <>
          <LocalModelPicker localModelId={answers.localModelId} onLocalModel={onLocalModel} />
          <p className={styles.note}>{t("onboarding.answersLocalNote")}</p>
          <p className={styles.note} data-testid="local-slow-note">
            {t("languageModel.slowNote")}
          </p>
        </>
      )}
      {answers.tier === "BYOK" && (
        <>
          <div className={styles.cloudBlock}>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{t("answering.vendorLabel")}</span>
              <Select
                aria-label={t("answering.vendorLabel")}
                value={vendorId}
                onChange={(event) => {
                  const next = event.target.value as AnswerVendor;
                  if (isByokVendor(next)) onVendor(next);
                }}
              >
                {byokVendors.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {t(candidate.labelKey as MessageKey)}
                  </option>
                ))}
              </Select>
            </label>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{t("answering.modelLabel")}</span>
              <Select
                aria-label={t("answering.modelLabel")}
                value={model?.id ?? ""}
                disabled
                onChange={() => undefined}
              >
                {model !== undefined && <option value={model.id}>{model.id}</option>}
              </Select>
            </label>
            {/* One row per provider: remounting on a switch resets the draft and the test verdict. */}
            <ApiKeyRow
              key={keyed.id}
              id={keyed.id}
              api={keyed.api}
              titleKey={keyed.titleKey}
              hintKey={keyed.hintKey}
              keyPrefix={keyed.keyPrefix}
              onKeyChange={onKeyChange}
            />
          </div>
          <p className={styles.note}>{t("onboarding.answersKeyNote", { provider: vendorName })}</p>
        </>
      )}

      <EffortFields
        model={answers.tier === "BYOK" ? (model ?? null) : null}
        value={answers.options}
      />

      <p className={styles.lockNote}>
        <Lock size={12} aria-hidden="true" />
        <span>{t("onboarding.answersTranscriptionLocal")}</span>
      </p>
      <p className={styles.note}>{t("onboarding.answersConfidential")}</p>
    </>
  );
}

/** The local model choice with its size and memory note, and the download it needs (Settings › Answers has the same). */
function LocalModelPicker({
  localModelId,
  onLocalModel,
}: {
  localModelId: string;
  onLocalModel: (modelId: string) => void;
}) {
  const t = useTranslations();
  const { models, pendingIds, errors, download, cancel } = useLlmDownloads();
  const runnable = models.filter((model) => isRunnable(model.entry));
  const current = runnable.find((model) => model.entry.id === localModelId) ?? null;

  if (models.length > 0 && runnable.length === 0) {
    return <p className={styles.note}>{t("onboarding.answersLocalNone")}</p>;
  }

  return (
    <div className={styles.cloudBlock} data-testid="setup-local-model">
      <label className={styles.field}>
        <span className={styles.fieldLabel}>{t("answering.modelLabel")}</span>
        <Select
          aria-label={t("answering.modelLabel")}
          value={current ? localModelId : ""}
          onChange={(event) => onLocalModel(event.target.value)}
        >
          {current === null && <option value="">{localModelId}</option>}
          {runnable.map((model) => (
            <option key={model.entry.id} value={model.entry.id}>
              {model.suggested
                ? t("languageModel.suggestedOption", { model: model.entry.id })
                : model.entry.id}
            </option>
          ))}
        </Select>
      </label>
      {current && isRunnable(current.entry) && (
        <>
          <p className={styles.note}>
            {[
              formatModelSize(current.entry.bytes),
              current.entry.tier ? t(TIER_LABEL[current.entry.tier]) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <MemoryFitNote model={current} className={styles.note} />
          {!current.ready && (
            <LlmDownloadPanel
              model={current}
              pending={pendingIds.has(current.entry.id)}
              error={errors[current.entry.id] ?? null}
              onDownload={() => download(current.entry.id)}
              onCancel={() => cancel(current.entry.id)}
              showSize={false}
            />
          )}
        </>
      )}
    </div>
  );
}
