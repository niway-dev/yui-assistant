import { existsSync } from "node:fs";
import { ipcMain } from "electron";
import { IPC_CHANNELS, LLM_CATALOG, llmCatalogEntry } from "@shared/types";
import type { LlmModelState } from "@shared/types";
import { computeLocalReasoningAvailable } from "../ai/reasoning-provider";
import { llamaModelPath } from "../transcription/runtime-locator";

export interface RegisterLlmModelsIpcOptions {
  /** `app.getPath("userData")` — the root every fixed-layout helper (`llamaModelPath`, `computeLocalReasoningAvailable`) resolves against. */
  userData: string;
  /** `AppSettings.localReasoningModelId`, read fresh on every `available()` call — never cached, matching `index.ts`'s own `resolveProvider` closure. */
  getLocalReasoningModelId: () => string;
  /** Injected so tests never depend on real weight files / a real `llama-server` binary on disk. Defaults to the real `reasoning-provider.ts` function. */
  computeLocalReasoningAvailable?: typeof computeLocalReasoningAvailable;
}

/**
 * The language-model subsystem (`task-5-brief.md`),
 * the `LLM_CATALOG` counterpart to `models.ipc.ts`. `list` returns every
 * catalog entry, verified or not — `models.ipc.ts`'s `WHISPER_CATALOG` is
 * always fully verified, so it never had to draw an unmeasured row.
 *
 * Deliberately narrower than `models.ipc.ts`: no `download`/`remove` here.
 * The developer setup installs verified catalog entries from their pinned
 * sources. In-app language-model downloads/removal remain a separate task.
 *
 * Every id arriving over IPC is untrusted input, resolved through
 * `llmCatalogEntry` before it ever becomes a path — the same discipline
 * `models.ipc.ts` documents for the identical reason.
 */
export function registerLlmModelsIpc(options: RegisterLlmModelsIpcOptions): void {
  const { userData, getLocalReasoningModelId } = options;
  const computeAvailable = options.computeLocalReasoningAvailable ?? computeLocalReasoningAvailable;

  function listState(): LlmModelState[] {
    return LLM_CATALOG.models.map((entry) => ({
      entry,
      onDisk: existsSync(llamaModelPath(userData, entry.file)),
      ready: computeAvailable(userData, entry),
    }));
  }

  ipcMain.handle(IPC_CHANNELS.llmModelsList, (): LlmModelState[] => listState());

  ipcMain.handle(IPC_CHANNELS.llmModelsAvailable, (): boolean => {
    const selectedId = getLocalReasoningModelId();
    return computeAvailable(userData, llmCatalogEntry(selectedId) ?? undefined);
  });
}
