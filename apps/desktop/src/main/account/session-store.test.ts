import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SafeStorageLike } from "../ai/credentials-store";
import {
  KeychainSessionStore,
  NO_SESSION_STORE,
  removeLegacySharedSession,
  removeLegacySimulatedAccount,
  sessionFileName,
  type StoredSession,
} from "./session-store";

const PROD = "https://askyui.app";
const DEV = "http://localhost:3001";

/**
 * A labelled fake of Electron's `safeStorage`: it "encrypts" by reversing and
 * base64-encoding, so a plain-text token can never appear in its output by accident.
 * The real `safeStorage` only exists inside a running Electron main process.
 */
function fakeSafeStorage(available: boolean): SafeStorageLike {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (plain) =>
      Buffer.from(Buffer.from(plain, "utf8").reverse().toString("base64"), "utf8"),
    decryptString: (encrypted) =>
      Buffer.from(Buffer.from(encrypted.toString("utf8"), "base64").reverse()).toString("utf8"),
  };
}

const SESSION: StoredSession = {
  token: "tok_SECRET_session_value",
  user: { email: "ana@example.com", name: "Ana Quispe" },
  plan: { kind: "cloud", status: "trial", trialEndsAt: 1_800_000_000_000 },
};

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "yui-session-"));
  file = join(dir, sessionFileName(PROD));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("KeychainSessionStore", () => {
  it("round-trips a session through an encrypted file, with no plain text on disk", () => {
    const store = new KeychainSessionStore(file, fakeSafeStorage(true), PROD);
    store.save(SESSION);

    const onDisk = readFileSync(file, "utf8");
    expect(onDisk).not.toContain("SECRET");
    expect(onDisk).not.toContain("ana@example.com");
    expect(readdirSync(dir)).toEqual(["account-askyui.app.enc"]);

    // A fresh store (a relaunch) reads it back.
    expect(new KeychainSessionStore(file, fakeSafeStorage(true), PROD).load()).toEqual(SESSION);
  });

  it("round-trips the optional main-only onboarding fields and keeps a legacy session loadable", () => {
    const store = new KeychainSessionStore(file, fakeSafeStorage(true), PROD);
    const withTrial: StoredSession = {
      ...SESSION,
      userId: "u1",
      trial: { included: 5, claimIds: ["claim-1"], enforcement: "soft" },
    };
    store.save(withTrial);
    expect(new KeychainSessionStore(file, fakeSafeStorage(true), PROD).load()).toEqual(withTrial);

    store.save(SESSION);
    expect(new KeychainSessionStore(file, fakeSafeStorage(true), PROD).load()).toEqual(SESSION);
  });

  it("forgets the session and removes the file", () => {
    const store = new KeychainSessionStore(file, fakeSafeStorage(true), PROD);
    store.save(SESSION);
    store.save(null);
    expect(existsSync(file)).toBe(false);
    expect(store.load()).toBeNull();
    expect(new KeychainSessionStore(file, fakeSafeStorage(true), PROD).load()).toBeNull();
  });

  it("never writes anything when encryption is unavailable, and keeps the session in memory", () => {
    const store = new KeychainSessionStore(file, fakeSafeStorage(false), PROD);
    expect(store.persistent).toBe(false);
    store.save(SESSION);

    expect(readdirSync(dir)).toEqual([]);
    expect(store.load()).toEqual(SESSION);
    // A relaunch has nothing to read.
    expect(new KeychainSessionStore(file, fakeSafeStorage(false), PROD).load()).toBeNull();
  });

  it("starts signed out when the file is corrupt or from another Mac", () => {
    writeFileSync(file, "not an encrypted blob");
    expect(new KeychainSessionStore(file, fakeSafeStorage(true), PROD).load()).toBeNull();
  });

  it("rejects a stored value of the wrong shape", () => {
    const safe = fakeSafeStorage(true);
    writeFileSync(file, safe.encryptString(JSON.stringify({ token: "", user: null })));
    expect(new KeychainSessionStore(file, safe, PROD).load()).toBeNull();
  });

  it("records the origin inside the encrypted blob", () => {
    const safe = fakeSafeStorage(true);
    new KeychainSessionStore(file, safe, PROD).save(SESSION);
    expect(JSON.parse(safe.decryptString(readFileSync(file)))).toMatchObject({ origin: PROD });
  });

  it("never loads a session another server issued, even from its own file", () => {
    const safe = fakeSafeStorage(true);
    new KeychainSessionStore(file, safe, DEV).save(SESSION);
    expect(new KeychainSessionStore(file, safe, PROD).load()).toBeNull();
  });

  it("rejects a blob with no origin, as the old shared file had", () => {
    const safe = fakeSafeStorage(true);
    writeFileSync(file, safe.encryptString(JSON.stringify(SESSION)));
    expect(new KeychainSessionStore(file, safe, PROD).load()).toBeNull();
  });

  it("keeps a development and a production session side by side", () => {
    const safe = fakeSafeStorage(true);
    const dev = { ...SESSION, token: "tok_dev" };
    new KeychainSessionStore(join(dir, sessionFileName(PROD)), safe, PROD).save(SESSION);
    new KeychainSessionStore(join(dir, sessionFileName(DEV)), safe, DEV).save(dev);

    expect(new KeychainSessionStore(join(dir, sessionFileName(PROD)), safe, PROD).load()).toEqual(
      SESSION,
    );
    expect(new KeychainSessionStore(join(dir, sessionFileName(DEV)), safe, DEV).load()).toEqual(
      dev,
    );
  });

  it("does not read the file while encryption is unavailable", () => {
    new KeychainSessionStore(file, fakeSafeStorage(true), PROD).save(SESSION);
    expect(new KeychainSessionStore(file, fakeSafeStorage(false), PROD).load()).toBeNull();
  });
});

describe("sessionFileName", () => {
  it("names the file after the origin's host and port", () => {
    expect(sessionFileName(PROD)).toBe("account-askyui.app.enc");
    expect(sessionFileName(DEV)).toBe("account-localhost-3001.enc");
    expect(sessionFileName("http://[::1]:3001")).toBe("account-___1_-3001.enc");
  });
});

describe("NO_SESSION_STORE", () => {
  it("keeps nothing", () => {
    NO_SESSION_STORE.save(SESSION);
    expect(NO_SESSION_STORE.load()).toBeNull();
    expect(NO_SESSION_STORE.persistent).toBe(false);
  });
});

describe("removeLegacySharedSession", () => {
  it("deletes the account.enc every build shared and leaves per-origin files", () => {
    writeFileSync(join(dir, "account.enc"), "old blob");
    new KeychainSessionStore(file, fakeSafeStorage(true), PROD).save(SESSION);
    removeLegacySharedSession(dir);
    expect(readdirSync(dir)).toEqual(["account-askyui.app.enc"]);
  });

  it("is fine when there is nothing to delete", () => {
    expect(() => removeLegacySharedSession(dir)).not.toThrow();
  });
});

describe("removeLegacySimulatedAccount", () => {
  it("deletes the demo account the simulated adapter left behind", () => {
    const legacy = join(dir, "account.json");
    writeFileSync(
      legacy,
      JSON.stringify({ user: { email: "user@example.com", name: "Alex Doe" } }),
    );
    removeLegacySimulatedAccount(dir);
    expect(existsSync(legacy)).toBe(false);
  });

  it("is fine when there is nothing to delete", () => {
    expect(() => removeLegacySimulatedAccount(dir)).not.toThrow();
  });
});
