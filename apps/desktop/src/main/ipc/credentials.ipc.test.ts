import { ipcMain } from "electron";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS } from "@shared/types";
import { CredentialsStore, type SafeStorageLike } from "../ai/credentials-store";
import type { GeminiSdkClient, GeminiStreamChunk } from "../ai/gemini-sdk-types";
import { registerCredentialsIpc } from "./credentials.ipc";

/** Same pattern as `models.ipc.test.ts`: `ipcMain.handle` recorded, handlers invoked directly. */
vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

type Handler = (event: unknown, ...args: unknown[]) => unknown;

function handlerFor(channel: string): Handler {
  for (const call of vi.mocked(ipcMain.handle).mock.calls) {
    if (call[0] === channel) return call[1] as Handler;
  }
  throw new Error(`no handler registered for ${channel}`);
}

/** Reversible and obviously fake — enough for the store to round-trip a key. */
const fakeSafeStorage: SafeStorageLike = {
  isEncryptionAvailable: () => true,
  encryptString: (plain) => Buffer.from(`enc:${plain}`),
  decryptString: (encrypted) => encrypted.toString().replace(/^enc:/, ""),
};

async function* oneChunk(): AsyncIterable<GeminiStreamChunk> {
  yield { candidates: [{ content: { parts: [{ text: "ok" }] } }] };
}

let dir: string;
let store: CredentialsStore;

beforeEach(async () => {
  vi.mocked(ipcMain.handle).mockClear();
  dir = await mkdtemp(join(tmpdir(), "credentials-ipc-"));
  store = new CredentialsStore(join(dir, "credentials.json"), fakeSafeStorage);
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("credentials:gemini-verify-key", () => {
  it("answers without any call when no key is stored, and never builds a client", async () => {
    const createClient = vi.fn<(apiKey: string) => GeminiSdkClient>();
    registerCredentialsIpc(store, { createClient });

    const result = await handlerFor(IPC_CHANNELS.credentialsGeminiVerifyKey)({});

    expect(result).toEqual({ ok: false, message: expect.stringMatching(/No Gemini API key/) });
    expect(createClient).not.toHaveBeenCalled();
  });

  it("hands the decrypted key to the client factory and reports the call's outcome", async () => {
    const generateContentStream = vi.fn(async () => oneChunk());
    const createClient = vi.fn((): GeminiSdkClient => ({ models: { generateContentStream } }));
    registerCredentialsIpc(store, { createClient });
    await handlerFor(IPC_CHANNELS.credentialsGeminiSetKey)({}, "AIza-real-looking-key");

    const result = await handlerFor(IPC_CHANNELS.credentialsGeminiVerifyKey)({});

    expect(createClient).toHaveBeenCalledWith("AIza-real-looking-key");
    expect(result).toEqual({
      ok: true,
      model: expect.stringMatching(/^gemini-/),
      models: expect.arrayContaining([expect.stringMatching(/^gemini-/)]),
    });
    // The default and its fallback were both tried (spec 2026-10-13, D11).
    expect(generateContentStream).toHaveBeenCalledTimes(2);
    // The key itself never travels back over IPC, in either shape.
    expect(JSON.stringify(result)).not.toContain("AIza");
  });

  it("scrubs a key fragment out of the vendor's message before it reaches the renderer", async () => {
    const createClient = (): GeminiSdkClient => ({
      models: {
        generateContentStream: async () => {
          throw new Error(
            "API key not valid: AIzaSyB1_this-looks-like-a-real-google-key-xyz was rejected.",
          );
        },
      },
    });
    registerCredentialsIpc(store, { createClient });
    await handlerFor(IPC_CHANNELS.credentialsGeminiSetKey)({}, "bad-key");

    await expect(handlerFor(IPC_CHANNELS.credentialsGeminiVerifyKey)({})).resolves.toEqual({
      ok: false,
      message: "API key not valid: [redacted] was rejected.",
    });
  });

  it("returns Google's message verbatim when the call is refused", async () => {
    const createClient = (): GeminiSdkClient => ({
      models: {
        generateContentStream: async () => {
          throw new Error("API key not valid. Please pass a valid API key.");
        },
      },
    });
    registerCredentialsIpc(store, { createClient });
    await handlerFor(IPC_CHANNELS.credentialsGeminiSetKey)({}, "bad-key");

    await expect(handlerFor(IPC_CHANNELS.credentialsGeminiVerifyKey)({})).resolves.toEqual({
      ok: false,
      message: "API key not valid. Please pass a valid API key.",
    });
  });
});
