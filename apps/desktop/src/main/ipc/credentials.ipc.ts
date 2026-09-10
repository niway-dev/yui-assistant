import { ipcMain } from "electron";
import { DEFAULT_GEMINI_MODEL_ID } from "@invisible-assistant/overlay-core/reasoning-selection";
import { IPC_CHANNELS } from "@shared/types";
import type { GeminiKeyVerification } from "@shared/types/credentials";
import type { CredentialsStore } from "../ai/credentials-store";
import { createGeminiSdkClient } from "../ai/gemini-sdk-client";
import type { GeminiSdkClient } from "../ai/gemini-sdk-types";
import { verifyGeminiKey } from "../ai/verify-gemini-key";

export interface RegisterCredentialsIpcOptions {
  /** The real SDK client factory by default; tests inject a fake so no key is ever handed to `GoogleGenAI`. */
  createClient?: (apiKey: string) => GeminiSdkClient;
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
      return verifyGeminiKey(createClient(apiKey), DEFAULT_GEMINI_MODEL_ID);
    },
  );
}
