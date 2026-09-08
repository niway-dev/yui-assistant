import { existsSync, unlinkSync } from "node:fs";
import { ipcMain } from "electron";
import { IPC_CHANNELS, LLM_CATALOG, llmCatalogEntry, type DownloadOutcome } from "@shared/types";
import type { LlmModelState } from "@shared/types";
import { computeLocalReasoningAvailable } from "../ai/reasoning-provider";
import { llamaModelPath } from "../transcription/runtime-locator";

export interface RegisterLlmModelsIpcOptions {
  /** `app.getPath("userData")` — the root every fixed-layout helper (`llamaModelPath`, `computeLocalReasoningAvailable`) resolves against. */
  userData: string;
  /** Live, re-read on every download attempt — a session can start after this subsystem is registered. */
  isSessionActive: () => boolean;
  /** `AppSettings.localReasoningModelId`, read fresh on every `available()` call — never cached, matching `index.ts`'s own `resolveProvider` closure. */
  getLocalReasoningModelId: () => string;
  /** Injected so tests never depend on real weight files / a real `llama-server` binary on disk. Defaults to the real `reasoning-provider.ts` function. */
  computeLocalReasoningAvailable?: typeof computeLocalReasoningAvailable;
}

/**
 * The language-model subsystem (`.superpowers/sdd/2026-09-08-local-reasoning/task-5-brief.md`),
 * the `LLM_CATALOG` counterpart to `models.ipc.ts`. Two real differences
 * from that module, both because the catalog itself is still deliberately
 * unmeasured (Task 7, deferred):
 *
 * - `list` returns every catalog entry, verified or not — `models.ipc.ts`'s
 *   `WHISPER_CATALOG` is always fully verified, so it never had to draw an
 *   unmeasured row.
 * - `download` never actually transfers anything: no shipped entry carries
 *   a download source (a pinned revision, a repo — `llm-catalog.json` has
 *   neither field yet), so it always settles with a `"failed"` outcome
 *   naming that, rather than the real, resumable, checksum-verified
 *   transfer `model-download.ts` performs for Whisper. Building that
 *   transfer now, against a source this catalog does not yet name, would be
 *   guessing at data nobody has measured — exactly what this whole plan
 *   refuses to do (`llm-catalog.ts`'s own doc comment). Task 7 is expected
 *   to add both the source field and the real fetch this handler is
 *   missing, once an entry actually has bytes to fetch.
 *
 * Every id arriving over IPC is untrusted input, resolved through
 * `llmCatalogEntry` before it ever becomes a path — the same discipline
 * `models.ipc.ts` documents for the identical reason.
 */
export function registerLlmModelsIpc(options: RegisterLlmModelsIpcOptions): void {
  const { userData, isSessionActive, getLocalReasoningModelId } = options;
  const computeAvailable = options.computeLocalReasoningAvailable ?? computeLocalReasoningAvailable;

  function resolveOrThrow(modelId: string) {
    const entry = llmCatalogEntry(modelId);
    if (!entry) throw new Error(`llm-models: unknown model id "${modelId}"`);
    return entry;
  }

  function listState(): LlmModelState[] {
    return LLM_CATALOG.models.map((entry) => ({
      entry,
      onDisk: existsSync(llamaModelPath(userData, entry.file)),
    }));
  }

  ipcMain.handle(IPC_CHANNELS.llmModelsList, (): LlmModelState[] => listState());

  ipcMain.handle(
    IPC_CHANNELS.llmModelsDownload,
    // async, deliberately, even though nothing here awaits anything: a
    // thrown `Error` inside a non-async handler throws synchronously when
    // called directly (as this module's own tests do) rather than
    // rejecting a promise — real Electron IPC papers over that difference
    // for the renderer, but every throwing handler in this codebase keeps
    // the same "always a promise" contract regardless.
    async (_event, modelId: string): Promise<DownloadOutcome> => {
      resolveOrThrow(modelId);
      if (isSessionActive()) {
        throw new Error("llm-models: cannot download while a session is running");
      }
      // See this module's own doc comment: no entry — verified or not — has
      // anywhere to fetch from yet. A settled outcome, not a throw: this is
      // an ordinary, expected-for-now state, not a caller error.
      return {
        status: "failed",
        message: "This model's download source is not configured in this build yet.",
      };
    },
  );

  ipcMain.handle(IPC_CHANNELS.llmModelsRemove, async (_event, modelId: string): Promise<void> => {
    const entry = resolveOrThrow(modelId);
    const filePath = llamaModelPath(userData, entry.file);
    // A no-op for a model that is not on disk, mirroring `models.ipc.ts`'s
    // own `remove` handler.
    if (existsSync(filePath)) unlinkSync(filePath);
  });

  ipcMain.handle(IPC_CHANNELS.llmModelsAvailable, (): boolean => {
    const selectedId = getLocalReasoningModelId();
    return computeAvailable(userData, llmCatalogEntry(selectedId) ?? undefined);
  });
}
