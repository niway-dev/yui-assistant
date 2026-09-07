import { useEffect, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { ModelState } from "@shared/types";
import { useSettings } from "@renderer/app/settings-context";
import { useSession } from "@renderer/features/session/session-context";
import { Button } from "@renderer/ui/button";
import { Card } from "@renderer/ui/card";
import styles from "./model-section.module.css";

const MB = 1024 * 1024;
const GB = MB * 1024;

/**
 * A size fact from the catalog's byte count, formatted for reading — never a
 * value copied from documentation. Binary units (1024-based), matching what
 * actually lands on disk.
 */
function formatModelSize(bytes: number): string {
  if (bytes >= GB) {
    const value = bytes / GB;
    return `${value < 10 ? value.toFixed(1) : Math.round(value)} GB`;
  }
  return `${Math.round(bytes / MB)} MB`;
}

/** Outcome of the most recent `download()` call for one model, kept only long enough to explain a checksum failure. */
type DownloadIssue = "checksum-failed" | null;

/**
 * The transcription model control (`.superpowers/sdd/2026-09-07-in-app-model-download`).
 * Replaces the app's only prior answer to "the model is missing" — a printed
 * shell command — with an in-app Download/Cancel/Delete surface driven by
 * `window.api.models`.
 *
 * States a size (a catalog fact) and what's on disk (a filesystem fact) only.
 * It never claims one model is more accurate, better, or faster than the
 * other — that judgement is gated on a benchmark nobody has run yet
 * (`src/shared/models/catalog.ts`'s `benchmark: null`). The list is rendered
 * in catalog order, never re-sorted by any property that would imply a
 * ranking.
 *
 * Each row is selectable. The selection is `AppSettings.transcriptionModelId`
 * — not the live engine's `TranscriptionEngineState.modelId` — so "Next
 * session uses: …" names the persisted choice regardless of what a currently
 * running session started with, and survives a restart. Selecting a model
 * that is not on disk is allowed: it is a statement of intent, and the
 * "model missing" path at session start already tells the person what to do
 * about it — selecting one never triggers a download by itself.
 */
export function ModelSection() {
  const t = useTranslations();
  const { currentSession } = useSession();
  const { settings, setTranscriptionModelId } = useSettings();
  const [models, setModels] = useState<ModelState[]>([]);
  const [issues, setIssues] = useState<Record<string, DownloadIssue>>({});
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  const blockedBySession = currentSession !== null;

  const refresh = async (): Promise<void> => {
    setModels(await window.api.models.list());
  };

  useEffect(() => {
    void refresh();
  }, []);

  useEffect(
    () =>
      window.api.models.onProgress((progress) => {
        setModels((current) =>
          current.map((model) =>
            model.entry.id === progress.modelId ? { ...model, progress } : model,
          ),
        );
      }),
    [],
  );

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
      const outcome = await window.api.models.download(modelId);
      setIssues((current) => ({
        ...current,
        [modelId]: outcome.status === "checksum-failed" ? "checksum-failed" : null,
      }));
    });
  };

  const cancel = (modelId: string): void => {
    void runAction(modelId, () => window.api.models.cancel(modelId));
  };

  const remove = (modelId: string): void => {
    void runAction(modelId, () => window.api.models.remove(modelId));
  };

  const select = (modelId: string): void => {
    void setTranscriptionModelId(modelId);
  };

  return (
    <Card title={t("models.title")} description={t("models.hint")}>
      <div data-testid="model-section">
        <p className={styles.nextSession}>
          {t("models.nextSession", { model: settings.transcriptionModelId })}
        </p>
        {blockedBySession && (
          <p className={styles.warning} role="alert">
            {t("models.blockedBySession")}
          </p>
        )}
        <div role="radiogroup" aria-label={t("models.title")}>
          {models.map((model) => (
            <ModelRow
              key={model.entry.id}
              model={model}
              selected={settings.transcriptionModelId === model.entry.id}
              disabled={blockedBySession || pendingIds.has(model.entry.id)}
              issue={issues[model.entry.id] ?? null}
              onSelect={() => select(model.entry.id)}
              onDownload={() => download(model.entry.id)}
              onCancel={() => cancel(model.entry.id)}
              onRemove={() => remove(model.entry.id)}
            />
          ))}
        </div>
      </div>
    </Card>
  );
}

interface ModelRowProps {
  model: ModelState;
  selected: boolean;
  disabled: boolean;
  issue: DownloadIssue;
  onSelect: () => void;
  onDownload: () => void;
  onCancel: () => void;
  onRemove: () => void;
}

function ModelRow({
  model,
  selected,
  disabled,
  issue,
  onSelect,
  onDownload,
  onCancel,
  onRemove,
}: ModelRowProps) {
  const t = useTranslations();
  const { entry, onDisk, progress } = model;
  const multilingual = entry.languages.includes("*");

  return (
    <div className={styles.row}>
      <div className={styles.content}>
        <input
          type="radio"
          name="transcription-model"
          className={styles.select}
          checked={selected}
          disabled={disabled}
          onChange={onSelect}
          aria-label={t("models.select", { model: entry.id })}
        />
        <div>
          <div className={styles.label}>{entry.id}</div>
          <p className={styles.meta}>{formatModelSize(entry.bytes)}</p>
          <p className={styles.meta}>
            {t(multilingual ? "models.multilingual" : "models.englishOnly")}
          </p>
          <p className={styles.status}>
            {progress
              ? t("models.downloading", {
                  received: formatModelSize(progress.receivedBytes),
                  total: formatModelSize(progress.totalBytes),
                })
              : onDisk
                ? t("models.onDisk")
                : t("models.notDownloaded")}
          </p>
          {issue === "checksum-failed" && (
            <p className={styles.warning} role="alert">
              {t("models.checksumFailed")}
            </p>
          )}
        </div>
      </div>
      <div className={styles.actions}>
        {onDisk ? (
          <Button variant="danger" disabled={disabled} onClick={onRemove}>
            {t("models.remove")}
          </Button>
        ) : progress ? (
          <Button variant="secondary" disabled={disabled} onClick={onCancel}>
            {t("models.cancel")}
          </Button>
        ) : (
          <Button variant="primary" disabled={disabled} onClick={onDownload}>
            {t("models.download")}
          </Button>
        )}
      </div>
    </div>
  );
}
