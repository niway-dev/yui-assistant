import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";
import type { DesktopApi } from "../src/shared/types";

/**
 * Credentials in `safeStorage`, never plaintext on disk
 * (`docs/execution-plan.md` Phase 8) — the one piece of this phase
 * demonstrable fully, honestly, end to end, right now, unlike the
 * network-dependent pieces (no `GEMINI_API_KEY` exists in this environment
 * at all). `safeStorage` is OS-keychain-backed local encryption, not a
 * network call, so it needs no credential to exercise for real — it does,
 * however, need a real, running Electron main process (a plain `vitest`
 * unit test importing `electron` directly only gets the CLI-stub export;
 * see `credentials-store.test.ts`'s own doc comment for the fake-based unit
 * coverage that runs everywhere). This is that real process, via
 * Playwright's `_electron` + `ElectronApplication.evaluate`, which runs a
 * function inside the app's actual main process.
 *
 * Two tests: the raw `safeStorage` API round trip (the SDK primitive
 * itself), and the full `CredentialsStore`-via-real-IPC round trip (this
 * app's actual wiring, reading the real `credentials.json` off disk
 * afterward). Both assert the plaintext value never appears anywhere in the
 * persisted file — not merely that `decryptString` returns the right value.
 *
 * If `safeStorage.isEncryptionAvailable()` reads `false` in whatever
 * environment runs this (no OS keychain reachable), the test reports that
 * honestly via `test.skip` with the real reported value, rather than
 * fabricating a pass — the same discipline Phase 2/4's own e2e suites use
 * for an environment wall they cannot get past.
 */

const APP_ENTRY = join(__dirname, "../out/main/index.js");
const FAKE_GEMINI_KEY = "AIzaSy-fake-not-a-real-key-e2e-credential-0000000000";

test.describe("safeStorage — credentials in safeStorage, never plaintext on disk", () => {
  test("the raw safeStorage API: encrypt/decrypt round-trips a real credential string", async () => {
    const userDataDir = mkdtempSync(join(tmpdir(), "invisible-assistant-e2e-safestorage-raw-"));
    const args = [APP_ENTRY, `--user-data-dir=${userDataDir}`];
    if (process.env.CI) args.push("--no-sandbox");

    const app = await electron.launch({ args });
    try {
      await app.firstWindow();

      const result = await app.evaluate(({ safeStorage }, plaintext: string) => {
        const available = safeStorage.isEncryptionAvailable();
        if (!available) return { available: false as const };
        const encrypted = safeStorage.encryptString(plaintext);
        return {
          available: true as const,
          encryptedBase64: encrypted.toString("base64"),
          decrypted: safeStorage.decryptString(encrypted),
        };
      }, FAKE_GEMINI_KEY);

      test.skip(
        !result.available,
        "safeStorage.isEncryptionAvailable() reported false in this environment — cannot demonstrate the real round trip here; reported honestly, not assumed.",
      );
      if (!result.available) return;

      expect(result.decrypted).toBe(FAKE_GEMINI_KEY);
      // The encrypted bytes, decoded as raw text, never contain the plaintext substring.
      expect(Buffer.from(result.encryptedBase64, "base64").toString("latin1")).not.toContain(
        FAKE_GEMINI_KEY,
      );
    } finally {
      await app.close();
      rmSync(userDataDir, { recursive: true, force: true });
    }
  });

  test("the real CredentialsStore, via this app's real IPC surface: round-trips a credential, and credentials.json on disk never contains its plaintext", async () => {
    const userDataDir = mkdtempSync(join(tmpdir(), "invisible-assistant-e2e-safestorage-store-"));
    const args = [APP_ENTRY, `--user-data-dir=${userDataDir}`];
    if (process.env.CI) args.push("--no-sandbox");

    const app = await electron.launch({ args });
    try {
      const available = await app.evaluate(({ safeStorage }) =>
        safeStorage.isEncryptionAvailable(),
      );
      test.skip(
        !available,
        "safeStorage.isEncryptionAvailable() reported false in this environment — cannot demonstrate the real round trip here; reported honestly, not assumed.",
      );
      if (!available) return;

      const page = await app.firstWindow();
      await page.waitForLoadState("domcontentloaded");

      // Before: no key configured.
      const hasKeyBefore: boolean = await page.evaluate(() =>
        (window as unknown as { api: DesktopApi }).api.credentials.geminiHasKey(),
      );
      expect(hasKeyBefore).toBe(false);

      // Set it through the real preload bridge -> real IPC -> real CredentialsStore -> real safeStorage.
      await page.evaluate(
        (key) => (window as unknown as { api: DesktopApi }).api.credentials.geminiSetKey(key),
        FAKE_GEMINI_KEY,
      );

      const hasKeyAfter: boolean = await page.evaluate(() =>
        (window as unknown as { api: DesktopApi }).api.credentials.geminiHasKey(),
      );
      expect(hasKeyAfter).toBe(true);

      // Read the real, on-disk credentials.json directly from this test's own
      // Node process — `--user-data-dir` (passed to `electron.launch` above)
      // is exactly what `app.getPath("userData")` resolves to inside the
      // main process too, so this reads the identical real file the app
      // itself wrote, without needing `app.evaluate` (whose callback runs in
      // an isolated eval context with neither `require` nor a working
      // dynamic `import()`, confirmed empirically — both throw there, even
      // though it genuinely is the real main process).
      const credentialsFileContents = readFileSync(join(userDataDir, "credentials.json"), "utf8");

      expect(credentialsFileContents).not.toContain(FAKE_GEMINI_KEY);
      expect(credentialsFileContents).toContain("geminiApiKeyEncryptedBase64");

      // Clearing it removes it — the same file, no lingering plaintext ever left behind.
      await page.evaluate(() =>
        (window as unknown as { api: DesktopApi }).api.credentials.geminiClearKey(),
      );
      const hasKeyAfterClear: boolean = await page.evaluate(() =>
        (window as unknown as { api: DesktopApi }).api.credentials.geminiHasKey(),
      );
      expect(hasKeyAfterClear).toBe(false);
    } finally {
      await app.close();
      rmSync(userDataDir, { recursive: true, force: true });
    }
  });
});
