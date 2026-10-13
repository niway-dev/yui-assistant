import { randomUUID } from "node:crypto";
import type { ProviderPort } from "@invisible-assistant/overlay-core/provider-port";
import { isRunnable, llmCatalogEntry } from "@shared/models/llm-catalog";
import { llamaBinaryPath, llamaModelPath } from "../transcription/runtime-locator";
import { cleanupOrphanedLlamaServer, startLlamaServer } from "./llama-process";
import { createLocalProvider } from "./local-provider";
import { log, logError } from "../observability/log";
import { LOCAL_NOT_VERIFIED_MESSAGE, LOCAL_START_FAILED_MESSAGE } from "./local-errors";

interface LocalReasoningOptions {
  userData: string;
  startServer?: typeof startLlamaServer;
  createPort?: typeof createLocalProvider;
  cleanupOrphans?: typeof cleanupOrphanedLlamaServer;
}

/** One child at a time, owned by a streamed request, including Ask, Recap and digest. */
export async function registerLocalReasoning(options: LocalReasoningOptions) {
  await (options.cleanupOrphans ?? cleanupOrphanedLlamaServer)(options.userData);
  const shutdown = new AbortController();
  let tail = Promise.resolve();
  // The catalog id of the model the current slot owner is loading or
  // running under `llama-server` right now — `null` whenever no request
  // holds the slot. `llm-models.ipc.ts` reads this through `activeModelId()`
  // below to refuse a download that would rewrite a file this same process
  // may still have mapped.
  let activeModelId: string | null = null;
  const port: ProviderPort = {
    async *sendToProvider(request, signal) {
      const combined = signal ? AbortSignal.any([signal, shutdown.signal]) : shutdown.signal;
      if (combined.aborted) return;
      const entry = llmCatalogEntry(request.model);
      if (!entry || !isRunnable(entry)) {
        log("warn", "local.not_verified", { model: request.model });
        yield { type: "error", message: LOCAL_NOT_VERIFIED_MESSAGE, model: request.model };
        return;
      }
      const previous = tail;
      let release!: () => void;
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      // A cancelled waiter releases its slot, but never jumps over the current owner.
      tail = previous.then(() => released);
      let server: Awaited<ReturnType<typeof startLlamaServer>> | undefined;
      try {
        await waitForTurn(previous, combined);
        if (combined.aborted) return;
        const startedAt = Date.now();
        log("info", "local.starting", { model: entry.id });
        activeModelId = entry.id;
        server = await (options.startServer ?? startLlamaServer)({
          binaryPath: llamaBinaryPath(options.userData),
          modelPath: llamaModelPath(options.userData, entry.file),
          userData: options.userData,
          engineRunId: randomUUID(),
          // Bound KV allocation instead of a model's own, much larger native
          // context (e.g. Phi-3.5's 128K) on a laptop — every catalog model,
          // Qwen3.5 tiers included, runs at this fixed context size.
          contextSize: 8192,
          signal: combined,
        });
        if (combined.aborted) return;
        log("info", "local.ready", { model: entry.id, elapsedMs: Date.now() - startedAt });
        yield* (options.createPort ?? createLocalProvider)(server.baseUrl).sendToProvider(
          request,
          combined,
        );
      } catch (error) {
        if (!combined.aborted) {
          // Logged raw, shown as a product sentence (spec D9).
          logError("local.start", error, { model: request.model });
          yield { type: "error", message: LOCAL_START_FAILED_MESSAGE, model: request.model };
        }
      } finally {
        try {
          await server?.stop();
        } finally {
          activeModelId = null;
          release();
        }
      }
    },
  };
  return {
    port,
    /** The model id currently loaded/running under this subsystem's one child slot, or `null` if none is. */
    activeModelId: (): string | null => activeModelId,
    async stop(): Promise<void> {
      shutdown.abort();
      await tail;
    },
  };
}

async function waitForTurn(previous: Promise<void>, signal: AbortSignal): Promise<void> {
  if (signal.aborted) throw signal.reason;
  let onAbort!: () => void;
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    await Promise.race([previous, aborted]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}
