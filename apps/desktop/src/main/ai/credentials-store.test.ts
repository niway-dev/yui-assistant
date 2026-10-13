import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CredentialsStore, type SafeStorageLike } from "./credentials-store";

/**
 * A deliberately fake, obviously-not-real `safeStorage` — a reversible
 * byte-rotation, clearly not OS keychain encryption — used ONLY to prove
 * this module's own file-handling logic (round-trip, atomic write,
 * corrupt-file recovery) without needing a real Electron process. The REAL
 * `safeStorage` round trip is `e2e/credentials-safe-storage.spec.ts`'s job.
 */
function createFakeSafeStorage(options: { available?: boolean } = {}): SafeStorageLike & {
  encryptCallCount: number;
} {
  const state = { encryptCallCount: 0 };
  return {
    isEncryptionAvailable: () => options.available ?? true,
    encryptString(plainText: string): Buffer {
      state.encryptCallCount += 1;
      const rotated = Buffer.from(plainText, "utf8").map((byte) => (byte + 1) % 256);
      return Buffer.concat([Buffer.from("FAKE:"), rotated]);
    },
    decryptString(encrypted: Buffer): string {
      const prefix = Buffer.from("FAKE:");
      if (!encrypted.subarray(0, prefix.length).equals(prefix)) {
        throw new Error("not a value this fake ever produced");
      }
      const rotated = encrypted.subarray(prefix.length);
      return Buffer.from(rotated.map((byte) => (byte + 255) % 256)).toString("utf8");
    },
    get encryptCallCount() {
      return state.encryptCallCount;
    },
  };
}

let dir: string;
let filePath: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "credentials-store-"));
  filePath = join(dir, "credentials.json");
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("CredentialsStore (safeStorage-backed, never plaintext on disk)", () => {
  it("returns null before any key has been set", async () => {
    const store = new CredentialsStore(filePath, createFakeSafeStorage());
    expect(await store.getGeminiApiKey()).toBeNull();
    expect(await store.hasGeminiApiKey()).toBe(false);
  });

  it("round-trips a credential through encrypt/store/read/decrypt", async () => {
    const safeStorage = createFakeSafeStorage();
    const store = new CredentialsStore(filePath, safeStorage);

    await store.setGeminiApiKey("AIzaSy-fake-not-a-real-key-0000000000");
    expect(safeStorage.encryptCallCount).toBe(1);

    expect(await store.hasGeminiApiKey()).toBe(true);
    expect(await store.getGeminiApiKey()).toBe("AIzaSy-fake-not-a-real-key-0000000000");
  });

  it("the on-disk file never contains the plaintext credential value", async () => {
    const plaintext = "AIzaSy-fake-not-a-real-key-0000000000";
    const store = new CredentialsStore(filePath, createFakeSafeStorage());

    await store.setGeminiApiKey(plaintext);

    const raw = await readFile(filePath, "utf8");
    expect(raw).not.toContain(plaintext);
    // The stored value is exactly the fake's own labelled ciphertext, base64-encoded.
    const parsed = JSON.parse(raw) as { geminiApiKeyEncryptedBase64: string };
    expect(Buffer.from(parsed.geminiApiKeyEncryptedBase64, "base64").toString("latin1")).toMatch(
      /^FAKE:/,
    );
  });

  it("clearGeminiApiKey removes the credential", async () => {
    const store = new CredentialsStore(filePath, createFakeSafeStorage());
    await store.setGeminiApiKey("a-key");
    await store.clearGeminiApiKey();

    expect(await store.getGeminiApiKey()).toBeNull();
    expect(await store.hasGeminiApiKey()).toBe(false);
  });

  it("refuses to store a key at all when OS-level encryption is unavailable — never falls back to plaintext", async () => {
    const store = new CredentialsStore(filePath, createFakeSafeStorage({ available: false }));
    await expect(store.setGeminiApiKey("a-key")).rejects.toThrow(/encryption is not available/);

    // Nothing was written at all — no file, not even a plaintext one.
    await expect(readFile(filePath, "utf8")).rejects.toThrow();
  });

  it("reads back null (not a crash) when encryption became unavailable after a key was already stored", async () => {
    const store = new CredentialsStore(filePath, createFakeSafeStorage());
    await store.setGeminiApiKey("a-key");

    const storeReadingLater = new CredentialsStore(
      filePath,
      createFakeSafeStorage({ available: false }),
    );
    expect(await storeReadingLater.getGeminiApiKey()).toBeNull();
  });

  it("a corrupted credentials file is treated as empty, not a crash", async () => {
    await mkdir(dir, { recursive: true });
    await writeFile(filePath, "{ not valid json", "utf8");
    const store = new CredentialsStore(filePath, createFakeSafeStorage());
    expect(await store.getGeminiApiKey()).toBeNull();
  });

  it("a crash between the temp write and the rename never corrupts an existing credential (atomic write)", async () => {
    const store = new CredentialsStore(filePath, createFakeSafeStorage());
    await store.setGeminiApiKey("first-key");

    // Simulate an interrupted second write: a leftover .tmp-* sibling, never renamed.
    await writeFile(`${filePath}.tmp-deadbeef`, "garbage, never renamed", "utf8");

    expect(await store.getGeminiApiKey()).toBe("first-key");
  });

  it("stores the Anthropic key encrypted, beside the others and independent of them (ADR-0031)", async () => {
    const plaintext = "sk-ant-api03-fake-not-a-real-key-0000000000";
    const store = new CredentialsStore(filePath, createFakeSafeStorage());
    await store.setGeminiApiKey("AIzaSy-fake-not-a-real-key-0000000000");

    expect(await store.hasAnthropicApiKey()).toBe(false);
    await store.setAnthropicApiKey(plaintext);

    expect(await readFile(filePath, "utf8")).not.toContain(plaintext);
    expect(await store.getAnthropicApiKey()).toBe(plaintext);

    await store.clearAnthropicApiKey();
    expect(await store.hasAnthropicApiKey()).toBe(false);
    expect(await store.getGeminiApiKey()).toBe("AIzaSy-fake-not-a-real-key-0000000000");
  });
});
