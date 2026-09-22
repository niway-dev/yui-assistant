import { randomUUID } from "node:crypto";
import type { ProviderPort } from "@invisible-assistant/overlay-core/provider-port";
import { isRunnable, llmCatalogEntry } from "@shared/models/llm-catalog";
import { llamaBinaryPath, llamaModelPath } from "../transcription/runtime-locator";
import { cleanupOrphanedLlamaServer, startLlamaServer } from "./llama-process";
import { createLocalProvider } from "./local-provider";
import { log } from "../observability/log";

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
  const port: ProviderPort = {
    async *sendToProvider(request, signal) {
      const combined = signal ? AbortSignal.any([signal, shutdown.signal]) : shutdown.signal;
      if (combined.aborted) return;
      const entry = llmCatalogEntry(request.model);
      if (!entry || !isRunnable(entry)) {
        yield { type: "error", message: `Local model is not verified: ${request.model}` };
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
        if (!combined.aborted)
          yield {
            type: "error",
            message: `Local reasoning failed: ${error instanceof Error ? error.message : String(error)}`,
          };
      } finally {
        try {
          await server?.stop();
        } finally {
          release();
        }
      }
    },
  };
  return {
    port,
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
