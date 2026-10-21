import { Cpu, KeyRound, Lock, ShieldCheck, type LucideIcon } from "lucide-react";
import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import {
  answeringTreeFor,
  DEFAULT_ANTHROPIC_MODEL_ID,
  DEFAULT_GEMINI_MODEL_ID,
  DEFAULT_LLM_MODEL_ID,
  DEFAULT_OPENAI_MODEL_ID,
  defaultAnswerPreferences,
  isRunnable,
  isSelectable,
  type AccountSnapshot,
  type ReasoningMode,
} from "@shared/types";
import { LlmDownloadPanel } from "@renderer/features/models/llm-download-panel";
import { MemoryFitNote } from "@renderer/features/models/memory-fit-note";
import { useLlmDownloads } from "@renderer/features/models/use-llm-downloads";
import { ApiKeyRow, type ApiKeyApi } from "@renderer/features/settings/api-key-row";
import {
  ANTHROPIC_KEY_API,
  GEMINI_KEY_API,
  OPENAI_KEY_API,
} from "@renderer/features/settings/api-key-apis";
import { formatModelSize } from "@renderer/features/settings/model-size";
import { Select } from "@renderer/ui/select";
import { CloudAccountStatus } from "./cloud-account-status";
import styles from "./setup-wizard.module.css";

export type CloudMode = Exclude<ReasoningMode, "local-llama">;

interface CloudProvider {
  mode: CloudMode;
  /** The product names are proper nouns, not translated copy. */
  model: string;
  company: string;
  /** The id the app actually calls by default; shown so the label cannot drift from it. */
  modelId: string;
  keyApi: ApiKeyApi;
  keyTitle: MessageKey;
  keyHint: MessageKey;
  keyRowId: "anthropic" | "openai" | "gemini";
}

/** Every cloud provider the app supports (ADR-0030, ADR-0031), each with its shipped default model. */
export const CLOUD_PROVIDERS: readonly CloudProvider[] = [
  {
    mode: "anthropic",
    model: "Claude Sonnet 5.5",
    company: "Anthropic",
    modelId: DEFAULT_ANTHROPIC_MODEL_ID,
    keyApi: ANTHROPIC_KEY_API,
    keyTitle: "settings.anthropicApiKeyTitle",
    keyHint: "settings.anthropicApiKeyHint",
    keyRowId: "anthropic",
  },
  {
    mode: "openai",
    model: "GPT-6.1 Sol",
    company: "OpenAI",
    modelId: DEFAULT_OPENAI_MODEL_ID,
    keyApi: OPENAI_KEY_API,
    keyTitle: "settings.openaiApiKeyTitle",
    keyHint: "settings.openaiApiKeyHint",
    keyRowId: "openai",
  },
  {
    mode: "gemini",
    model: "Gemini 3.8 Flash",
    company: "Google",
    modelId: DEFAULT_GEMINI_MODEL_ID,
    keyApi: GEMINI_KEY_API,
    keyTitle: "settings.geminiApiKeyTitle",
    keyHint: "settings.geminiApiKeyHint",
    keyRowId: "gemini",
  },
];

export function cloudProvider(mode: CloudMode): CloudProvider {
  return CLOUD_PROVIDERS.find((provider) => provider.mode === mode)!;
}

/** Whether the selected provider's key is stored — read live, never from a saved preference. */
export function cloudHasKey(mode: CloudMode): Promise<boolean> {
  return cloudProvider(mode).keyApi.hasKey();
}

const TIER_LABEL = {
  low: "languageModel.tierLow",
  medium: "languageModel.tierMedium",
  high: "languageModel.tierHigh",
} as const;

/**
 * Whether the Cloud tier can be chosen: the answering tree says so (ADR-0069).
 * It is `coming-soon` today, so the card is drawn disabled with "Coming soon",
 * and a dev override (`VITE_YUI_ANSWER_TIERS`) can open it.
 */
export function isCloudTierSelectable(): boolean {
  const tree = answeringTreeFor(defaultAnswerPreferences(DEFAULT_LLM_MODEL_ID));
  const cloud = tree.tiers.find((tier) => tier.id === "CLOUD");
  return cloud !== undefined && isSelectable(cloud.status);
}

/** Where answers run, or `null` when none is chosen (a replay never starts there). */
export type AnswersWhere = "cloud" | "local" | "own-key";

/**
 * Stage 1, Answers (design "Onboarding v2"): three cards, Cloud first and
 * preselected on a first run — once cloud answers ship. Until then
 * (`isCloudTierSelectable`, ADR-0068) Cloud is drawn disabled with "Coming
 * soon" and Local is preselected. Signing in already happened (the welcome screen,
 * ADR-0054), so Cloud only reads the account snapshot; Local and Own key
 * keep the real flows they always had (the local model download, the
 * provider key stored in the credentials API). There is no Yui Cloud provider
 * in the app yet, so Cloud answers are simulated; the wizard says so in its
 * footer and in the readiness list.
 */
export function AnswersStep({
  where,
  ownProvider,
  localModelId,
  account,
  onWhere,
  onOwnProvider,
  onLocalModel,
  onKeyChange,
}: {
  where: AnswersWhere | null;
  ownProvider: CloudMode;
  localModelId: string;
  account: AccountSnapshot | null;
  onWhere: (where: AnswersWhere) => void;
  onOwnProvider: (mode: CloudMode) => void;
  onLocalModel: (modelId: string) => void;
  /** Told after the key row saves or removes a key, so the wizard re-reads it. */
  onKeyChange: (hasKey: boolean) => void;
}) {
  const t = useTranslations();
  const provider = cloudProvider(ownProvider);
  const cloudSelectable = isCloudTierSelectable();

  return (
    <>
      <div className={styles.cards} role="radiogroup" aria-label={t("onboarding.answersTitle")}>
        <WhereCard
          name="setup-answers"
          value="cloud"
          checked={where === "cloud"}
          icon={ShieldCheck}
          title={t("onboarding.answersCloudTitle")}
          body={t("onboarding.answersCloudBody")}
          foot={t("onboarding.answersCloudFoot")}
          tag={t(cloudSelectable ? "onboarding.answersCloudTag" : "common.comingSoon")}
          tone={cloudSelectable ? "recommended" : "soon"}
          disabled={!cloudSelectable}
          onSelect={() => onWhere("cloud")}
        />
        <WhereCard
          name="setup-answers"
          value="local"
          checked={where === "local"}
          icon={Cpu}
          title={t("onboarding.answersLocalTitle")}
          body={t("onboarding.answersLocalBody")}
          foot={t("onboarding.answersLocalFoot")}
          onSelect={() => onWhere("local")}
        />
        <WhereCard
          name="setup-answers"
          value="own-key"
          checked={where === "own-key"}
          icon={KeyRound}
          title={t("onboarding.answersOwnKeyTitle")}
          body={t("onboarding.answersOwnKeyBody")}
          foot={t("onboarding.answersOwnKeyFoot")}
          onSelect={() => onWhere("own-key")}
        />
      </div>

      {where === "cloud" && (
        <CloudAccountStatus
          snapshot={account}
          onUseLocal={() => onWhere("local")}
          onUseOwnKey={() => onWhere("own-key")}
        />
      )}
      {where === "local" && (
        <>
          <LocalModelPicker localModelId={localModelId} onLocalModel={onLocalModel} />
          <p className={styles.note}>{t("onboarding.answersLocalNote")}</p>
          <p className={styles.note} data-testid="local-slow-note">
            {t("languageModel.slowNote")}
          </p>
        </>
      )}
      {where === "own-key" && (
        <>
          <div className={styles.cloudBlock}>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{t("onboarding.answersProviderLabel")}</span>
              <Select
                aria-label={t("onboarding.answersProviderLabel")}
                value={ownProvider}
                onChange={(event) => onOwnProvider(event.target.value as CloudMode)}
              >
                {CLOUD_PROVIDERS.map((candidate) => (
                  <option key={candidate.mode} value={candidate.mode}>
                    {`${candidate.model} · ${candidate.company}`}
                  </option>
                ))}
              </Select>
            </label>
            {/* One row per provider: remounting on a switch resets the draft and the test verdict. */}
            <ApiKeyRow
              key={provider.mode}
              id={provider.keyRowId}
              api={provider.keyApi}
              titleKey={provider.keyTitle}
              hintKey={provider.keyHint}
              onKeyChange={onKeyChange}
            />
          </div>
          <p className={styles.note}>
            {t("onboarding.answersKeyNote", { provider: provider.company })}
          </p>
        </>
      )}

      <p className={styles.lockNote}>
        <Lock size={12} aria-hidden="true" />
        <span>{t("onboarding.answersTranscriptionLocal")}</span>
      </p>
      <p className={styles.note}>{t("onboarding.answersConfidential")}</p>
    </>
  );
}

function WhereCard({
  name,
  value,
  checked,
  icon: Icon,
  title,
  body,
  foot,
  tag,
  tone,
  disabled = false,
  onSelect,
}: {
  name: string;
  value: string;
  checked: boolean;
  icon: LucideIcon;
  title: string;
  body: string;
  foot: string;
  /** Cloud's offer, or "Coming soon" on a card that cannot be chosen yet. Local never has one. */
  tag?: string;
  tone?: "recommended" | "soon";
  /** A card for answers this build cannot give yet (ADR-0068): drawn, never selectable. */
  disabled?: boolean;
  onSelect: () => void;
}) {
  return (
    <label className={styles.whereCard} data-checked={checked} data-disabled={disabled}>
      <span className={styles.whereHead}>
        <input
          type="radio"
          name={name}
          value={value}
          checked={checked}
          disabled={disabled}
          onChange={onSelect}
        />
        <Icon size={16} aria-hidden="true" />
        <span className={styles.whereTitle}>{title}</span>
      </span>
      {tag && (
        <span className={styles.tag} data-tone={tone}>
          {tag}
        </span>
      )}
      <span className={styles.itemNote}>{body}</span>
      <span className={styles.footNote}>{foot}</span>
    </label>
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
        <span className={styles.fieldLabel}>{t("onboarding.answersModelLabel")}</span>
        <Select
          aria-label={t("onboarding.answersModelLabel")}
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

/** The company behind a cloud mode, for the readiness row and the key note. */
export function providerName(mode: CloudMode): string {
  return cloudProvider(mode).company;
}
