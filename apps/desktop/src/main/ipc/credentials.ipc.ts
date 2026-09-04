import { ipcMain } from "electron";
import { IPC_CHANNELS } from "@shared/types";
import type { CredentialsStore } from "../ai/credentials-store";

/**
 * Credentials in `safeStorage`, never plaintext on disk
 * (`docs/execution-plan.md` Phase 8). The renderer never receives the key
 * back — `geminiHasKey` is the only read this surface offers, matching
 * `profiles:is-locked`'s own "renderer only ever finds out via a narrow,
 * specific question" shape rather than exposing the store wholesale.
 */
export function registerCredentialsIpc(store: CredentialsStore): void {
  ipcMain.handle(IPC_CHANNELS.credentialsGeminiHasKey, () => store.hasGeminiApiKey());

  ipcMain.handle(IPC_CHANNELS.credentialsGeminiSetKey, (_event, apiKey: unknown) => {
    if (typeof apiKey !== "string" || apiKey.trim().length === 0) {
      throw new Error("credentials:gemini-set-key expects a non-empty string");
    }
    return store.setGeminiApiKey(apiKey.trim());
  });

  ipcMain.handle(IPC_CHANNELS.credentialsGeminiClearKey, () => store.clearGeminiApiKey());
}
