import { useEffect, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { isRunnable, type LlmModelState } from "@shared/types";
import { useSettings } from "@renderer/app/settings-context";
import { useSession } from "@renderer/features/session/session-context";
import { Card } from "@renderer/ui/card";
import { formatModelSize } from "./model-size";
import styles from "./catalog-row.module.css";

/**
 * The language-model control (`task-5-brief.md`),
 * `model-section.tsx`'s counterpart for `local-llama` reasoning. Follows
 * that component's shape — a `Card`, a "next session" line, a disabled-
 * during-a-session `radiogroup` of catalog rows, size/scope as catalog
 * facts, on-disk as a filesystem fact — and shares its one genuinely
 * identical piece, `formatModelSize` (`./model-size.ts`).
 *
 * It does not share `model-section.tsx`'s row component, because the two
 * catalogs have a genuinely different readiness axis. `WHISPER_CATALOG` is
 * always fully verified — "on disk or not" is the only question a Whisper
 * row ever asks. `LLM_CATALOG` also includes unverified entries: those rows
 * have no measured size and are drawn inert on purpose. Forcing one
 * shared row component to also carry that branch would be exactly the
 * "wrapper that fits both by accident" the plan's own self-review warns
 * against — see this file's `LanguageModelRow` instead.
 *
 * There is no Download/Delete here at all, unlike `model-section.tsx`:
 * `window.api.llmModels` ships only `list`/`available`; the developer setup
 * installs verified entries from their pinned sources. In-app downloads remain deferred. See
 * `IPC_CHANNELS.llmModelsList`'s own doc comment.
 *
 * Selection here writes `AppSettings.localReasoningModelId` — the exact
 * counterpart of `transcriptionModelId` on the Whisper side, and the one
 * `reasoning-provider.ts`'s `computeLocalReasoningAvailable` judges (see
 * that function's own doc comment). Selecting an unverified entry is not
 * offered: unlike a Whisper row (always verified, so "not on disk yet" is
 * the only ordinary state), an unverified LLM entry cannot run at all, so
 * there is nothing a selection of it could honestly mean yet — the whole
 * row, radio included, is disabled.
 *
 * The rule that outlives this task: never a claim that one model is
 * better, faster, or recommended. Language coverage is descriptive catalog
 * metadata (`entry.languages`), stated as what the model card says, never
 * as a tested claim. `data-testid="language-model-section"` wraps the
 * `<Card>` itself, not just its body, so this rule's own guard test covers
 * the title and hint too — `<Card>` renders both in a `<header>` sibling of
 * its children, outside anything a testid placed only inside the card body
 * would catch.
 */
export function LanguageModelSection() {
  const t = useTranslations();
  const { currentSession } = useSession();
  const { settings, setLocalReasoningModelId } = useSettings();
  const [models, setModels] = useState<LlmModelState[]>([]);
  const blockedBySession = currentSession !== null;

  useEffect(() => {
    void window.api.llmModels.list().then(setModels);
  }, []);

  const select = (modelId: string): void => {
    void setLocalReasoningModelId(modelId);
  };

  return (
    <div data-testid="language-model-section">
      <Card title={t("languageModel.title")} description={t("languageModel.hint")}>
        <p className={styles.nextSession}>
          {t("languageModel.nextSession", { model: settings.localReasoningModelId })}
        </p>
        <p className={styles.meta}>{t("languageModel.notDownloadableYet")}</p>
        {blockedBySession && (
          <p className={styles.warning} role="alert">
            {t("languageModel.blockedBySession")}
          </p>
        )}
        <div role="radiogroup" aria-label={t("languageModel.title")}>
          {models.map((model) => (
            <LanguageModelRow
              key={model.entry.id}
              model={model}
              selected={settings.localReasoningModelId === model.entry.id}
              disabled={blockedBySession}
              onSelect={() => select(model.entry.id)}
            />
          ))}
        </div>
      </Card>
    </div>
  );
}

interface LanguageModelRowProps {
  model: LlmModelState;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}

const TIER_LABEL_KEYS = {
  low: "languageModel.tierLow",
  medium: "languageModel.tierMedium",
  high: "languageModel.tierHigh",
} as const;

function LanguageModelRow({ model, selected, disabled, onSelect }: LanguageModelRowProps) {
  const t = useTranslations();
  const { entry, onDisk } = model;
  // An unverified entry cannot run at all — the whole row stays inert
  // regardless of session state, not only while one is running.
  const rowDisabled = disabled || !isRunnable(entry);

  return (
    <div className={styles.row}>
      <div className={styles.content}>
        <input
          type="radio"
          name="local-reasoning-model"
          className={styles.select}
          checked={selected}
          disabled={rowDisabled}
          onChange={onSelect}
          aria-label={t("languageModel.select", { model: entry.id })}
        />
        <div>
          <div className={styles.label}>{entry.id}</div>
          {entry.tier && <p className={styles.meta}>{t(TIER_LABEL_KEYS[entry.tier])}</p>}
          {isRunnable(entry) && <p className={styles.meta}>{formatModelSize(entry.bytes)}</p>}
          <p className={styles.meta}>
            {entry.languages.includes("*")
              ? t("languageModel.multilingual")
              : t("languageModel.languages", { languages: entry.languages.join(", ") })}
          </p>
          {isRunnable(entry) ? (
            <p className={styles.status}>
              {onDisk ? t("languageModel.onDisk") : t("languageModel.notDownloaded")}
            </p>
          ) : (
            <p className={styles.unverified}>{t("languageModel.unverified")}</p>
          )}
        </div>
      </div>
    </div>
  );
}
