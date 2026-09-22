import type { ModelEntry, WhisperModelEntry } from "../models/catalog";

/**
 * The renderer-facing shape of a download's live progress. Structurally
 * identical to `DownloadProgress` in `src/main/transcription/model-download.ts`
 * (that file is main-only — `tsconfig.web.json` never includes `src/main`,
 * so the renderer/preload boundary carries its own copy of the shape rather
 * than importing across it; `models.ipc.ts` is what makes the two line up).
 */
export interface DownloadProgress {
  modelId: string;
  receivedBytes: number;
  totalBytes: number;
}

/** Mirrors `DownloadOutcome` in `model-download.ts` — see `DownloadProgress`'s comment above for why this is a separate, structurally-identical copy rather than a cross-boundary import. */
export type DownloadOutcome =
  | { status: "done"; path: string }
  | { status: "cancelled" }
  | { status: "checksum-failed"; expected: string; actual: string }
  | { status: "failed"; message: string };

/** One catalog entry plus what the main process currently knows about it on disk. */
export interface ModelState {
  entry: WhisperModelEntry;
  onDisk: boolean;
  /** Present only while this model is downloading. */
  progress: DownloadProgress | null;
}

/**
 * One `LLM_CATALOG` entry plus its on-disk state — the language-model
 * control's own counterpart to {@link ModelState}. `entry` is the full
 * `ModelEntry` union (unlike `ModelState`, which only ever carries a
 * `WhisperModelEntry`), because most shipped entries are `verified: false`
 * (`llm-catalog.ts`'s own doc comment) and still need to be listed — no
 * progress field, because there is no `llmModels.download` to report one
 * for: no catalog entry carries a download source yet (Task 7, deferred),
 * so `window.api.llmModels` ships only `list`/`available` (see
 * `IPC_CHANNELS.llmModelsList`'s own doc comment for why that surface is
 * narrower than `models`'s on purpose, for now).
 */
export interface LlmModelState {
  entry: ModelEntry;
  onDisk: boolean;
  /** Verified, weights on disk and the llama-server engine present — the same check a local Ask makes before it runs. */
  ready: boolean;
}
