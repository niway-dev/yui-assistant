import { ipcMain } from "electron";
import { createAnthropicChat } from "@tanstack/ai-anthropic";
import { createOpenaiChat } from "@tanstack/ai-openai";
import { IPC_CHANNELS } from "@shared/types";
import type { GeminiKeyVerification } from "@shared/types/credentials";
import type { CredentialsStore } from "../ai/credentials-store";
import { createGeminiSdkClient } from "../ai/gemini-sdk-client";
import type { GeminiSdkClient } from "../ai/gemini-sdk-types";
import { scrubApiKeys } from "@invisible-assistant/overlay-core/api-key-scrub";
import { verifyGeminiKeyChain } from "../ai/verify-gemini-key";
import { verifyAnthropicKeyChain } from "../ai/verify-anthropic-key";
import { verifyOpenaiKeyChain } from "../ai/verify-openai-key";
import type { AnyTextAdapter } from "@tanstack/ai";

export interface RegisterCredentialsIpcOptions {
  /** The real SDK client factory by default; tests inject a fake so no key is ever handed to `GoogleGenAI`. */
  createClient?: (apiKey: string) => GeminiSdkClient;
  /** Same idea for OpenAI: tests inject a fake adapter so no key reaches OpenAI. */
  createOpenaiAdapter?: (apiKey: string, model: string) => AnyTextAdapter;
  /** Same idea for Anthropic (ADR-0031). */
  createAnthropicAdapter?: (apiKey: string, model: string) => AnyTextAdapter;
}

/**
 * Credentials in `safeStorage`, never plaintext on disk
 * (`docs/execution-plan.md` Phase 8). The renderer never receives the key
 * back — `geminiHasKey` and `geminiVerifyKey` are the only reads this
 * surface offers, matching `profiles:is-locked`'s own "renderer only ever
 * finds out via a narrow, specific question" shape rather than exposing the
 * store wholesale. Verification decrypts the key here, in main, uses it for
 * one minimal call, and returns only whether that call succeeded.
 */
export function registerCredentialsIpc(
  store: CredentialsStore,
  options: RegisterCredentialsIpcOptions = {},
): void {
  const createClient = options.createClient ?? createGeminiSdkClient;

  ipcMain.handle(IPC_CHANNELS.credentialsGeminiHasKey, () => store.hasGeminiApiKey());

  ipcMain.handle(IPC_CHANNELS.credentialsGeminiSetKey, (_event, apiKey: unknown) => {
    if (typeof apiKey !== "string" || apiKey.trim().length === 0) {
      throw new Error("credentials:gemini-set-key expects a non-empty string");
    }
    return store.setGeminiApiKey(apiKey.trim());
  });

  ipcMain.handle(IPC_CHANNELS.credentialsGeminiClearKey, () => store.clearGeminiApiKey());

  ipcMain.handle(
    IPC_CHANNELS.credentialsGeminiVerifyKey,
    async (): Promise<GeminiKeyVerification> => {
      const apiKey = await store.getGeminiApiKey();
      if (!apiKey) return { ok: false, message: "No Gemini API key is stored on this Mac." };
      return scrubVerification(await verifyGeminiKeyChain(createClient(apiKey)));
    },
  );

  ipcMain.handle(IPC_CHANNELS.credentialsOpenaiHasKey, () => store.hasOpenaiApiKey());

  ipcMain.handle(IPC_CHANNELS.credentialsOpenaiSetKey, (_event, apiKey: unknown) => {
    if (typeof apiKey !== "string" || apiKey.trim().length === 0) {
      throw new Error("credentials:openai-set-key expects a non-empty string");
    }
    return store.setOpenaiApiKey(apiKey.trim());
  });

  ipcMain.handle(IPC_CHANNELS.credentialsOpenaiClearKey, () => store.clearOpenaiApiKey());

  ipcMain.handle(
    IPC_CHANNELS.credentialsOpenaiVerifyKey,
    async (): Promise<GeminiKeyVerification> => {
      const apiKey = await store.getOpenaiApiKey();
      if (!apiKey) return { ok: false, message: "No OpenAI API key is stored on this Mac." };
      return scrubVerification(
        await verifyOpenaiKeyChain(
          (model) =>
            options.createOpenaiAdapter?.(apiKey, model) ??
            createOpenaiChat(model as Parameters<typeof createOpenaiChat>[0], apiKey),
        ),
      );
    },
  );

  ipcMain.handle(IPC_CHANNELS.credentialsAnthropicHasKey, () => store.hasAnthropicApiKey());

  ipcMain.handle(IPC_CHANNELS.credentialsAnthropicSetKey, (_event, apiKey: unknown) => {
    if (typeof apiKey !== "string" || apiKey.trim().length === 0) {
      throw new Error("credentials:anthropic-set-key expects a non-empty string");
    }
    return store.setAnthropicApiKey(apiKey.trim());
  });

  ipcMain.handle(IPC_CHANNELS.credentialsAnthropicClearKey, () => store.clearAnthropicApiKey());

  ipcMain.handle(
    IPC_CHANNELS.credentialsAnthropicVerifyKey,
    async (): Promise<GeminiKeyVerification> => {
      const apiKey = await store.getAnthropicApiKey();
      if (!apiKey) return { ok: false, message: "No Anthropic API key is stored on this Mac." };
      return scrubVerification(
        await verifyAnthropicKeyChain(
          (model) =>
            options.createAnthropicAdapter?.(apiKey, model) ??
            createAnthropicChat(model as Parameters<typeof createAnthropicChat>[0], apiKey),
        ),
      );
    },
  );
}

/**
 * A vendor's own error text is shown verbatim in Settings, and a rejected
 * key's 401 can echo part of that key, so every message crossing to the
 * renderer is scrubbed with the same rule the logs use.
 */
function scrubVerification(result: GeminiKeyVerification): GeminiKeyVerification {
  if (!result.ok) return { ...result, message: scrubApiKeys(result.message) };
  if (result.warnings === undefined) return result;
  return {
    ...result,
    warnings: result.warnings.map((warning) => ({
      ...warning,
      message: scrubApiKeys(warning.message),
    })),
  };
}
