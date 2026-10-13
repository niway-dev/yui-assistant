/**
 * Credentials in `safeStorage`, never plaintext on disk
 * (`docs/execution-plan.md` Phase 8; `09-reimplementation-reference.md` §6:
 * "The new application should use Electron `safeStorage` (OS keychain-backed)
 * for the key material and keep the same file split for everything else" —
 * this file is that split: a dedicated `credentials.json`, separate from
 * `settings.json`, holding only encrypted bytes.
 *
 * `safeStorage` is genuinely usable and testable right now with no external
 * service or key needed — it is OS-keychain-backed local encryption, not a
 * network call — but it only works from inside a real, running Electron
 * process; a plain `vitest` unit test importing `electron` directly gets the
 * CLI-stub export, not the real native binding. So this module takes
 * `safeStorage` as an injected dependency (this codebase's established
 * "take dependencies as parameters" pattern, e.g. `content-protection-gate.ts`,
 * `permission-status.ts`):
 *
 * - `credentials-store.test.ts` injects a small, clearly-labelled **fake**
 *   `SafeStorageLike` to prove this module's own file-handling logic
 *   (round-trip, atomic write, corrupt-file recovery, "never plaintext on
 *   disk" using a value the fake's own encoding would never produce
 *   verbatim) — this is genuinely real evidence for the parts of this module
 *   that are this module's own responsibility.
 * - `e2e/credentials-safe-storage.spec.ts` drives the REAL `electron.safeStorage`
 *   from inside a real, running Electron main process (via Playwright's
 *   `_electron` + `electronApp.evaluate`) — the one piece of this phase that
 *   can be demonstrated fully, honestly, end to end, right now. See that
 *   file's own doc comment.
 */

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { dirname } from "node:path";

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

interface CredentialsFileShape {
  /** Base64 of `safeStorage.encryptString(...)`'s own output — never the plaintext key, never even base64 of the plaintext. */
  geminiApiKeyEncryptedBase64?: string;
  /** Same encoding, for the OpenAI key (ADR-0030). */
  openaiApiKeyEncryptedBase64?: string;
  /** Same encoding, for the Anthropic key (ADR-0031). */
  anthropicApiKeyEncryptedBase64?: string;
}

type KeyField =
  | "geminiApiKeyEncryptedBase64"
  | "openaiApiKeyEncryptedBase64"
  | "anthropicApiKeyEncryptedBase64";

function isEnoent(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: unknown }).code === "ENOENT"
  );
}

export class CredentialsStore {
  private readonly filePath: string;
  private readonly safeStorage: SafeStorageLike;

  constructor(filePath: string, safeStorage: SafeStorageLike) {
    this.filePath = filePath;
    this.safeStorage = safeStorage;
  }

  /** `null` when no key has ever been set, or when it cannot be decrypted (e.g. OS-level encryption became unavailable, or the file is from a different machine). Never throws for either case — a missing/unreadable credential is a legitimate state the caller (the confidential-gate/reasoning-provider wiring) must handle, not a crash. */
  async getGeminiApiKey(): Promise<string | null> {
    const data = await this.readFileOrDefault();
    if (!data.geminiApiKeyEncryptedBase64) return null;
    if (!this.safeStorage.isEncryptionAvailable()) return null;
    try {
      return this.safeStorage.decryptString(
        Buffer.from(data.geminiApiKeyEncryptedBase64, "base64"),
      );
    } catch {
      return null;
    }
  }

  /** Throws if OS-level encryption genuinely is not available — this store never falls back to writing plaintext. */
  async setGeminiApiKey(apiKey: string): Promise<void> {
    if (!this.safeStorage.isEncryptionAvailable()) {
      throw new Error(
        "credentials-store.ts: OS-level encryption is not available on this machine; refusing to store the API key at all rather than write it in plaintext.",
      );
    }
    const encrypted = this.safeStorage.encryptString(apiKey);
    const data = await this.readFileOrDefault();
    data.geminiApiKeyEncryptedBase64 = encrypted.toString("base64");
    await this.writeFileAtomic(data);
  }

  async clearGeminiApiKey(): Promise<void> {
    const data = await this.readFileOrDefault();
    delete data.geminiApiKeyEncryptedBase64;
    await this.writeFileAtomic(data);
  }

  async hasGeminiApiKey(): Promise<boolean> {
    const data = await this.readFileOrDefault();
    return Boolean(data.geminiApiKeyEncryptedBase64);
  }

  async getOpenaiApiKey(): Promise<string | null> {
    return this.getKey("openaiApiKeyEncryptedBase64");
  }

  async setOpenaiApiKey(apiKey: string): Promise<void> {
    await this.setKey("openaiApiKeyEncryptedBase64", apiKey);
  }

  async clearOpenaiApiKey(): Promise<void> {
    const data = await this.readFileOrDefault();
    delete data.openaiApiKeyEncryptedBase64;
    await this.writeFileAtomic(data);
  }

  async hasOpenaiApiKey(): Promise<boolean> {
    const data = await this.readFileOrDefault();
    return Boolean(data.openaiApiKeyEncryptedBase64);
  }

  async getAnthropicApiKey(): Promise<string | null> {
    return this.getKey("anthropicApiKeyEncryptedBase64");
  }

  async setAnthropicApiKey(apiKey: string): Promise<void> {
    await this.setKey("anthropicApiKeyEncryptedBase64", apiKey);
  }

  async clearAnthropicApiKey(): Promise<void> {
    const data = await this.readFileOrDefault();
    delete data.anthropicApiKeyEncryptedBase64;
    await this.writeFileAtomic(data);
  }

  async hasAnthropicApiKey(): Promise<boolean> {
    const data = await this.readFileOrDefault();
    return Boolean(data.anthropicApiKeyEncryptedBase64);
  }

  /** The Gemini getter's contract, for any stored key. */
  private async getKey(field: KeyField): Promise<string | null> {
    const data = await this.readFileOrDefault();
    const stored = data[field];
    if (!stored) return null;
    if (!this.safeStorage.isEncryptionAvailable()) return null;
    try {
      return this.safeStorage.decryptString(Buffer.from(stored, "base64"));
    } catch {
      return null;
    }
  }

  /** The Gemini setter's contract, for any stored key: never plaintext. */
  private async setKey(field: KeyField, apiKey: string): Promise<void> {
    if (!this.safeStorage.isEncryptionAvailable()) {
      throw new Error(
        "credentials-store.ts: OS-level encryption is not available on this machine; refusing to store the API key at all rather than write it in plaintext.",
      );
    }
    const encrypted = this.safeStorage.encryptString(apiKey);
    const data = await this.readFileOrDefault();
    data[field] = encrypted.toString("base64");
    await this.writeFileAtomic(data);
  }

  private async readFileOrDefault(): Promise<CredentialsFileShape> {
    try {
      const raw = await readFile(this.filePath, "utf8");
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === "object" && parsed !== null) return parsed as CredentialsFileShape;
      return {};
    } catch (error) {
      // Missing file (first run) and a corrupted file are both treated the
      // same way SettingsStore treats its own file: start fresh rather than
      // crash the app over a preferences/credentials file.
      if (isEnoent(error)) return {};
      return {};
    }
  }

  private async writeFileAtomic(data: CredentialsFileShape): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    const tmpPath = `${this.filePath}.tmp-${randomBytes(6).toString("hex")}`;
    await writeFile(tmpPath, JSON.stringify(data, null, 2), "utf8");
    await rename(tmpPath, this.filePath);
  }
}
