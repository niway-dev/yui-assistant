import { describe, expect, it, vi } from "vitest";
import type {
  ProviderPort,
  ProviderRequest,
} from "@invisible-assistant/overlay-core/provider-port";
import { collectProviderResponse } from "@invisible-assistant/overlay-core/provider-port";
import { registerLocalReasoning } from "./local-reasoning";
import { LOCAL_NOT_VERIFIED_MESSAGE, LOCAL_START_FAILED_MESSAGE } from "./local-errors";
import type { LlamaServerHandle } from "./llama-process";

const request: ProviderRequest = {
  model: "phi-3.5-mini-instruct",
  systemPrompt: "test",
  messages: [],
};
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function handle(): LlamaServerHandle {
  return {
    pid: 42,
    port: 1234,
    baseUrl: "http://127.0.0.1:1234",
    exited: Promise.resolve(),
    stop: vi.fn(async () => {}),
  };
}
const successPort = (): ProviderPort => ({
  async *sendToProvider() {
    yield { type: "done", model: "gemini-2.5-flash", text: "ok", finishReason: "stop" };
  },
});

describe("request-owned local reasoning", () => {
  it("starts with the catalog model, bounds context, and releases the child after completion", async () => {
    const child = handle();
    const startServer = vi.fn(async () => child);
    const cleanupOrphans = vi.fn(async () => "none" as const);
    const service = await registerLocalReasoning({
      userData: "/data",
      startServer,
      cleanupOrphans,
      createPort: successPort,
    });
    await collectProviderResponse(service.port.sendToProvider(request));
    expect(cleanupOrphans).toHaveBeenCalledWith("/data");
    expect(startServer).toHaveBeenCalledWith(
      expect.objectContaining({
        modelPath: "/data/models/llm/Phi-3.5-mini-instruct-Q4_K_M.gguf",
        contextSize: 8192,
      }),
    );
    expect(child.stop).toHaveBeenCalledOnce();
    await service.stop();
  });

  it("reports the active model id only while a request owns the slot", async () => {
    const gate = deferred();
    const service = await registerLocalReasoning({
      userData: "/data",
      startServer: async () => handle(),
      cleanupOrphans: async () => "none",
      createPort: () => ({
        async *sendToProvider() {
          await gate.promise;
          yield { type: "done", model: "gemini-2.5-flash", text: "ok", finishReason: "stop" };
        },
      }),
    });
    expect(service.activeModelId()).toBeNull();
    const pending = collectProviderResponse(service.port.sendToProvider(request));
    await vi.waitFor(() => expect(service.activeModelId()).toBe(request.model));
    gate.resolve();
    await pending;
    expect(service.activeModelId()).toBeNull();
    await service.stop();
  });

  it("cancels a queued request immediately without allowing the next request to overtake the owner", async () => {
    const gate = deferred();
    let calls = 0;
    const startServer = vi.fn(async () => handle());
    const service = await registerLocalReasoning({
      userData: "/data",
      startServer,
      cleanupOrphans: async () => "none",
      createPort: () => ({
        async *sendToProvider() {
          if (++calls === 1) await gate.promise;
          yield { type: "done", model: "gemini-2.5-flash", text: "ok", finishReason: "stop" };
        },
      }),
    });
    const first = collectProviderResponse(service.port.sendToProvider(request));
    await vi.waitFor(() => expect(calls).toBe(1));
    const cancel = new AbortController();
    const second = Array.fromAsync(service.port.sendToProvider(request, cancel.signal));
    const third = collectProviderResponse(service.port.sendToProvider(request));
    cancel.abort();
    expect(await second).toEqual([]);
    expect(startServer).toHaveBeenCalledTimes(1);
    gate.resolve();
    await Promise.all([first, third]);
    expect(startServer).toHaveBeenCalledTimes(2);
    await service.stop();
  });

  it("reaps the child on consumer early return and can serve another request", async () => {
    const child = handle();
    const service = await registerLocalReasoning({
      userData: "/data",
      startServer: async () => child,
      cleanupOrphans: async () => "none",
      createPort: () => ({
        async *sendToProvider() {
          yield { type: "text-delta", text: "first" };
          yield { type: "done", model: "gemini-2.5-flash", text: "first", finishReason: "stop" };
        },
      }),
    });
    for await (const _event of service.port.sendToProvider(request)) break;
    expect(child.stop).toHaveBeenCalledOnce();
    await collectProviderResponse(service.port.sendToProvider(request));
    expect(child.stop).toHaveBeenCalledTimes(2);
    await service.stop();
  });

  it("aborts a loading child on shutdown and rejects subsequent work", async () => {
    const loading = deferred();
    const startServer = vi.fn(async (options) => {
      loading.resolve();
      await new Promise<void>((resolve) =>
        options.signal.addEventListener("abort", () => resolve(), { once: true }),
      );
      throw new Error("cancelled");
    });
    const service = await registerLocalReasoning({
      userData: "/data",
      startServer,
      cleanupOrphans: async () => "none",
    });
    const events = Array.fromAsync(service.port.sendToProvider(request));
    await loading.promise;
    await service.stop();
    expect(await events).toEqual([]);
    expect(await Array.fromAsync(service.port.sendToProvider(request))).toEqual([]);
    expect(startServer).toHaveBeenCalledOnce();
  });

  it("reports a startup failure and releases the queue so a retry can succeed", async () => {
    const startServer = vi
      .fn()
      .mockRejectedValueOnce(new Error("bad runtime"))
      .mockResolvedValue(handle());
    const service = await registerLocalReasoning({
      userData: "/data",
      startServer,
      cleanupOrphans: async () => "none",
      createPort: successPort,
    });
    // The raw failure goes to the log; the person sees a product sentence (spec D9).
    await expect(collectProviderResponse(service.port.sendToProvider(request))).rejects.toThrow(
      LOCAL_START_FAILED_MESSAGE,
    );
    await expect(
      collectProviderResponse(service.port.sendToProvider(request)),
    ).resolves.toMatchObject({ text: "ok" });
    await service.stop();
  });
});

describe("registerLocalReasoning — friendly errors (spec D9)", () => {
  it("shows a product sentence for a model that is not verified", async () => {
    const service = await registerLocalReasoning({
      userData: "/data",
      cleanupOrphans: async () => "none",
    });

    await expect(
      collectProviderResponse(service.port.sendToProvider({ ...request, model: "no-such-model" })),
    ).rejects.toThrow(LOCAL_NOT_VERIFIED_MESSAGE);
    await service.stop();
  });
});
