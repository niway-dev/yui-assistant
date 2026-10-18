import { useEffect } from "react";
import type { useTranscriptionEngines } from "@renderer/features/models/use-transcription-engines";
import { LOCAL_TRANSCRIPTION } from "./readiness-stage";
import { autoDownloadSession } from "./parakeet-auto-download-session";

type Engines = ReturnType<typeof useTranscriptionEngines>;

/**
 * Starts Parakeet's checkpoint download when the wizard opens and it is not on
 * disk. It is the same main-process download the Get ready panel triggers, so
 * it keeps going after the wizard closes. Never starts when the checkpoint is
 * already there, a download is running, the engine binary is missing from this
 * build, or an attempt was already made this session (failed or cancelled ones
 * are never retried automatically).
 */
export function useParakeetAutoDownload(engines: Engines): void {
  const model = engines.modelFor(LOCAL_TRANSCRIPTION.mode);
  const { download, pending } = engines;
  useEffect(() => {
    if (autoDownloadSession.attempted || model === null || pending) return;
    // A download already in flight (started elsewhere) counts as the attempt.
    if (model.progress) {
      autoDownloadSession.attempted = true;
      return;
    }
    if (model.onDisk || !model.engineReady) return;
    autoDownloadSession.attempted = true;
    download(model.id);
  }, [model, pending, download]);
}
