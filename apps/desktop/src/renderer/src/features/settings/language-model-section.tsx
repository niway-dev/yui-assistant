import { useEffect, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { isRunnable, type DownloadOutcome, type LlmModelState } from "@shared/types";
import { useSettings } from "@renderer/app/settings-context";
import { useSession } from "@renderer/features/session/session-context";
import { Button } from "@renderer/ui/button";
import { Card } from "@renderer/ui/card";
import { formatModelSize } from "./model-size";
import styles from "./language-model-section.module.css";

/**
 * The language-model control (`.superpowers/sdd/2026-09-08-local-reasoning/task-5-brief.md`),
 * `model-section.tsx`'s counterpart for `local-llama` reasoning. Follows
 * that component's shape — a `Card`, a "next session" line, a disabled-
 * during-a-session `radiogroup` of catalog rows, size/scope as catalog
 * facts, on-disk as a filesystem fact — and shares its one genuinely
 * identical piece, `formatModelSize` (`./model-size.ts`).
 *
 * It does not share `model-section.tsx`'s row component, because the two
 * catalogs have a genuinely different readiness axis. `WHISPER_CATALOG` is
 * always fully verified — "on disk or not" is the only question a Whisper
 * row ever asks. `LLM_CATALOG` ships every entry `verified: false` today
 * (`llm-catalog.ts`'s own doc comment): most rows here have *no* size to
 * show, no download to offer, and are drawn inert on purpose. Forcing one
 * shared row component to also carry that branch would be exactly the
 * "wrapper that fits both by accident" the plan's own self-review warns
 * against — see this file's `LanguageModelRow` instead.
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
 * as a tested claim.
 */
export function LanguageModelSection() {
  const t = useTranslations();
  const { currentSession } = useSession();
  const { settings, setLocalReasoningModelId } = useSettings();
  const [models, setModels] = useState<LlmModelState[]>([]);
  const [issues, setIssues] = useState<Record<string, string | null>>({});
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  const blockedBySession = currentSession !== null;

  const refresh = async (): Promise<void> => {
    setModels(await window.api.llmModels.list());
  };

  useEffect(() => {
    void refresh();
  }, []);

  const runAction = async (modelId: string, action: () => Promise<void>): Promise<void> => {
    setPendingIds((current) => new Set(current).add(modelId));
    try {
      await action();
    } finally {
      setPendingIds((current) => {
        const next = new Set(current);
        next.delete(modelId);
        return next;
      });
      await refresh();
    }
  };

  const download = (modelId: string): void => {
    void runAction(modelId, async () => {
      const outcome = await window.api.llmModels.download(modelId);
      setIssues((current) => ({ ...current, [modelId]: describeDownloadIssue(outcome) }));
    });
  };

  const remove = (modelId: string): void => {
    void runAction(modelId, () => window.api.llmModels.remove(modelId));
  };

  const select = (modelId: string): void => {
    void setLocalReasoningModelId(modelId);
  };

  return (
    <Card title={t("languageModel.title")} description={t("languageModel.hint")}>
      <div data-testid="language-model-section">
        <p className={styles.nextSession}>
          {t("languageModel.nextSession", { model: settings.localReasoningModelId })}
        </p>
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
              disabled={blockedBySession || pendingIds.has(model.entry.id)}
              issue={issues[model.entry.id] ?? null}
              onSelect={() => select(model.entry.id)}
              onDownload={() => download(model.entry.id)}
              onRemove={() => remove(model.entry.id)}
            />
          ))}
        </div>
      </div>
    </Card>
  );
}

interface LanguageModelRowProps {
  model: LlmModelState;
  selected: boolean;
  disabled: boolean;
  issue: string | null;
  onSelect: () => void;
  onDownload: () => void;
  onRemove: () => void;
}

/**
 * `outcome.message` verbatim for "failed" — main's own wording (see
 * `llm-models.ipc.ts`'s own doc comment on why nothing here can succeed
 * yet). "checksum-failed" and "cancelled" are handled for completeness —
 * every `DownloadOutcome` variant this app has, not only the one this
 * module's own download handler currently returns — rather than a
 * non-exhaustive switch a future variant could silently fall through.
 */
function describeDownloadIssue(outcome: DownloadOutcome): string | null {
  switch (outcome.status) {
    case "done":
      return null;
    case "failed":
      return outcome.message;
    case "checksum-failed":
      return `Expected checksum ${outcome.expected}, got ${outcome.actual}.`;
    case "cancelled":
      return null;
  }
}

function LanguageModelRow({
  model,
  selected,
  disabled,
  issue,
  onSelect,
  onDownload,
  onRemove,
}: LanguageModelRowProps) {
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
          {issue && (
            <p className={styles.warning} role="alert">
              {issue}
            </p>
          )}
        </div>
      </div>
      {isRunnable(entry) && (
        <div className={styles.actions}>
          {onDisk ? (
            <Button variant="danger" disabled={disabled} onClick={onRemove}>
              {t("languageModel.remove")}
            </Button>
          ) : (
            <Button variant="primary" disabled={disabled} onClick={onDownload}>
              {t("languageModel.download")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
