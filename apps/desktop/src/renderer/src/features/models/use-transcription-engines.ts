import { useCallback, useEffect, useState } from "react";
import type {
  DownloadProgress,
  TranscriptionEngineOption,
  TranscriptionMode,
  TranscriptionModelState,
} from "@shared/types";

/**
 * The Home/Settings-shared driver for the local transcription engines and
 * their checkpoint download — `useLlmDownloads`' counterpart, so the two
 * surfaces never disagree about whether Parakeet is installed or how far its
 * download has got.
 *
 * Re-read on every mount: coming back to Home after a download (or a
 * terminal install) is when a person expects to see it.
 */
export function useTranscriptionEngines() {
  const [engines, setEngines] = useState<TranscriptionEngineOption[] | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    setEngines(await window.api.transcription.engines());
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(
    () =>
      window.api.transcription.onModelProgress((progress: DownloadProgress) => {
        setEngines(
          (current) =>
            current?.map((engine) =>
              engine.model.id === progress.modelId
                ? { ...engine, model: { ...engine.model, progress } }
                : engine,
            ) ?? current,
        );
      }),
    [],
  );

  /** `null` while the list loads: unknown is not "missing", and greying out a working engine reads as a bug. */
  const installed = useCallback(
    (mode: TranscriptionMode): boolean | null =>
      engines?.find((engine) => engine.mode === mode)?.installed ?? null,
    [engines],
  );

  const modelFor = useCallback(
    (mode: TranscriptionMode): TranscriptionModelState | null =>
      engines?.find((engine) => engine.mode === mode)?.model ?? null,
    [engines],
  );

  const download = useCallback(
    (modelId: string): void => {
      setError(null);
      setPending(true);
      void (async () => {
        try {
          const outcome = await window.api.transcription.downloadModel(modelId);
          if (outcome.status === "checksum-failed") setError("checksum-failed");
          else if (outcome.status === "failed") setError(outcome.message);
        } catch (caught) {
          setError(caught instanceof Error ? caught.message : String(caught));
        } finally {
          setPending(false);
          await refresh();
        }
      })();
    },
    [refresh],
  );

  const cancel = useCallback(
    (modelId: string): void => {
      void (async () => {
        await window.api.transcription.cancelModelDownload(modelId);
        await refresh();
      })();
    },
    [refresh],
  );

  return { installed, modelFor, pending, error, download, cancel };
}
