import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import {
  DEFAULT_ANTHROPIC_MODEL_ID,
  DEFAULT_GEMINI_MODEL_ID,
  DEFAULT_OPENAI_MODEL_ID,
  isRunnable,
  type ReasoningMode,
} from "@shared/types";
import { LlmDownloadPanel } from "@renderer/features/models/llm-download-panel";
import { useLlmDownloads } from "@renderer/features/models/use-llm-downloads";
import { ApiKeyRow, type ApiKeyApi } from "@renderer/features/settings/api-key-row";
import {
  ANTHROPIC_KEY_API,
  GEMINI_KEY_API,
  OPENAI_KEY_API,
} from "@renderer/features/settings/api-key-apis";
import { formatModelSize } from "@renderer/features/settings/model-size";
import { Select } from "@renderer/ui/select";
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

/** Where answers run, or `null` on a first run before the person has picked one. */
export type AnswersWhere = "local" | "cloud";

/**
 * Stage 1, Access: connect a provider key (then the provider and its key) or
 * keep answers on this Mac (then the local model). The prototype's first card,
 * "Let Yui handle AI setup", is left out on purpose: it is a managed service
 * with a plan that does not exist yet (brief §11.4), so its "Use my own
 * setup" level is shown directly.
 */
export function AnswersStep({
  where,
  cloudMode,
  localModelId,
  onWhere,
  onCloudMode,
  onLocalModel,
  onKeyChange,
}: {
  where: AnswersWhere | null;
  cloudMode: CloudMode;
  localModelId: string;
  onWhere: (where: AnswersWhere) => void;
  onCloudMode: (mode: CloudMode) => void;
  onLocalModel: (modelId: string) => void;
  /** Told after the key row saves or removes a key, so the wizard re-reads it. */
  onKeyChange: (hasKey: boolean) => void;
}) {
  const t = useTranslations();
  const provider = cloudProvider(cloudMode);

  return (
    <>
      <div className={styles.cards} role="radiogroup" aria-label={t("onboarding.answersTitle")}>
        <WhereCard
          name="setup-answers"
          value="cloud"
          checked={where === "cloud"}
          title={t("onboarding.answersCloudTitle")}
          body={t("onboarding.answersCloudBody")}
          tag={t("onboarding.answersCloudTag")}
          tone="cloud"
          onSelect={() => onWhere("cloud")}
        />
        <WhereCard
          name="setup-answers"
          value="local"
          checked={where === "local"}
          title={t("onboarding.answersLocalTitle")}
          body={t("onboarding.answersLocalBody")}
          tag={t("onboarding.answersLocalTag")}
          tone="private"
          onSelect={() => onWhere("local")}
        />
      </div>

      {where === "local" && (
        <>
          <p className={styles.note}>{t("onboarding.answersLocalNote")}</p>
          <LocalModelPicker localModelId={localModelId} onLocalModel={onLocalModel} />
        </>
      )}
      {where === "cloud" && (
        <div className={styles.cloudBlock}>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>{t("onboarding.answersProviderLabel")}</span>
            <Select
              aria-label={t("onboarding.answersProviderLabel")}
              value={cloudMode}
              onChange={(event) => onCloudMode(event.target.value as CloudMode)}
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
          <p className={styles.note}>
            {t("onboarding.answersKeyNote", { provider: provider.company })}
          </p>
        </div>
      )}
      <p className={styles.note}>{t("onboarding.answersConfidential")}</p>
    </>
  );
}

function WhereCard({
  name,
  value,
  checked,
  title,
  body,
  tag,
  tone,
  onSelect,
}: {
  name: string;
  value: string;
  checked: boolean;
  title: string;
  body: string;
  tag: string;
  tone: "private" | "cloud";
  onSelect: () => void;
}) {
  return (
    <label className={styles.whereCard} data-checked={checked}>
      <span className={styles.whereHead}>
        <input type="radio" name={name} value={value} checked={checked} onChange={onSelect} />
        <span className={styles.whereTitle}>{title}</span>
      </span>
      <span className={styles.itemNote}>{body}</span>
      <span className={styles.tag} data-tone={tone}>
        {tag}
      </span>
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
    <div className={styles.cloudBlock}>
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
              {model.entry.id}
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
