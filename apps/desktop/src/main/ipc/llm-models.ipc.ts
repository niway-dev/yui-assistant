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
 * The language-model subsystem (`.superpowers/sdd/2026-09-08-local-reasoning/task-5-brief.md`),
 * the `LLM_CATALOG` counterpart to `models.ipc.ts`. `list` returns every
 * catalog entry, verified or not — `models.ipc.ts`'s `WHISPER_CATALOG` is
 * always fully verified, so it never had to draw an unmeasured row.
 *
 * Deliberately narrower than `models.ipc.ts`: no `download`/`remove` here.
 * No shipped entry carries a download source (a pinned revision, a repo —
 * `llm-catalog.json` has neither field yet), so there is nothing yet for
 * either to do — `download` could only ever settle with a `"failed"`
 * outcome, and `remove` nothing an unverified entry ever put on disk. Task 7
 * is expected to add both, along with the source field and the real,
 * resumable, checksum-verified fetch `model-download.ts` performs for
 * Whisper, once an entry actually has bytes to fetch — see
 * `llm-catalog.ts`'s own doc comment and `IPC_CHANNELS.llmModelsList`'s.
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
    }));
  }

  ipcMain.handle(IPC_CHANNELS.llmModelsList, (): LlmModelState[] => listState());

  ipcMain.handle(IPC_CHANNELS.llmModelsAvailable, (): boolean => {
    const selectedId = getLocalReasoningModelId();
    return computeAvailable(userData, llmCatalogEntry(selectedId) ?? undefined);
  });
}
