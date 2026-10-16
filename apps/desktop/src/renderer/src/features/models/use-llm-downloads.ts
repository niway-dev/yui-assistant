import { useCallback, useEffect, useState } from "react";
import type { DownloadProgress, LlmModelState } from "@shared/types";

/**
 * The Home/Settings-shared driver for `window.api.llmModels` (roadmap §1,
 * "In-app model downloads with a disk-space check"). Both surfaces need the
 * exact same three things — the live catalog state, an in-flight-download
 * indicator per model, and the last failure per model — so this hook is the
 * one place that owns them, matching `model-section.tsx`'s own
 * fetch/refresh/progress shape for the Whisper catalog rather than
 * inventing a second one.
 *
 * `errors` holds a plain string a caller can render directly:
 * `"checksum-failed"` is translated by the caller (`models.checksumFailed`,
 * an existing key both surfaces already share), anything else is the exact
 * message the main process reported — never copy invented here.
 */
export function useLlmDownloads() {
  const [models, setModels] = useState<LlmModelState[]>([]);
  /** `false` until the first `list()` resolves: an empty `models` before then means "not read yet", not "none". */
  const [loaded, setLoaded] = useState(false);
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});

  const refresh = useCallback(async (): Promise<void> => {
    setModels(await window.api.llmModels.list());
    setLoaded(true);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(
    () =>
      window.api.llmModels.onProgress((progress: DownloadProgress) => {
        setModels((current) =>
          current.map((model) =>
            model.entry.id === progress.modelId ? { ...model, progress } : model,
          ),
        );
      }),
    [],
  );

  const clearError = useCallback((modelId: string): void => {
    setErrors((current) => {
      if (!(modelId in current)) return current;
      const next = { ...current };
      delete next[modelId];
      return next;
    });
  }, []);

  const download = useCallback(
    (modelId: string): void => {
      clearError(modelId);
      setPendingIds((current) => new Set(current).add(modelId));
      void (async () => {
        try {
          const outcome = await window.api.llmModels.download(modelId);
          if (outcome.status === "checksum-failed") {
            setErrors((current) => ({ ...current, [modelId]: "checksum-failed" }));
          } else if (outcome.status === "failed") {
            setErrors((current) => ({ ...current, [modelId]: outcome.message }));
          }
        } catch (error) {
          setErrors((current) => ({
            ...current,
            [modelId]: error instanceof Error ? error.message : String(error),
          }));
        } finally {
          setPendingIds((current) => {
            const next = new Set(current);
            next.delete(modelId);
            return next;
          });
          await refresh();
        }
      })();
    },
    [clearError, refresh],
  );

  const cancel = useCallback(
    (modelId: string): void => {
      void (async () => {
        await window.api.llmModels.cancel(modelId);
        await refresh();
      })();
    },
    [refresh],
  );

  return { models, loaded, refresh, pendingIds, errors, download, cancel };
}
