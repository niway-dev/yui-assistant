import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SafeStorageLike } from "../ai/credentials-store";
import {
  KeychainSessionStore,
  removeLegacySimulatedAccount,
  type StoredSession,
} from "./session-store";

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
  file = join(dir, "account.enc");
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("KeychainSessionStore", () => {
  it("round-trips a session through an encrypted file, with no plain text on disk", () => {
    const store = new KeychainSessionStore(file, fakeSafeStorage(true));
    store.save(SESSION);

    const onDisk = readFileSync(file, "utf8");
    expect(onDisk).not.toContain("SECRET");
    expect(onDisk).not.toContain("ana@example.com");
    expect(readdirSync(dir)).toEqual(["account.enc"]);

    // A fresh store (a relaunch) reads it back.
    expect(new KeychainSessionStore(file, fakeSafeStorage(true)).load()).toEqual(SESSION);
  });

  it("forgets the session and removes the file", () => {
    const store = new KeychainSessionStore(file, fakeSafeStorage(true));
    store.save(SESSION);
    store.save(null);
    expect(existsSync(file)).toBe(false);
    expect(store.load()).toBeNull();
    expect(new KeychainSessionStore(file, fakeSafeStorage(true)).load()).toBeNull();
  });

  it("never writes anything when encryption is unavailable, and keeps the session in memory", () => {
    const store = new KeychainSessionStore(file, fakeSafeStorage(false));
    expect(store.persistent).toBe(false);
    store.save(SESSION);

    expect(readdirSync(dir)).toEqual([]);
    expect(store.load()).toEqual(SESSION);
    // A relaunch has nothing to read.
    expect(new KeychainSessionStore(file, fakeSafeStorage(false)).load()).toBeNull();
  });

  it("starts signed out when the file is corrupt or from another Mac", () => {
    writeFileSync(file, "not an encrypted blob");
    expect(new KeychainSessionStore(file, fakeSafeStorage(true)).load()).toBeNull();
  });

  it("rejects a stored value of the wrong shape", () => {
    const safe = fakeSafeStorage(true);
    writeFileSync(file, safe.encryptString(JSON.stringify({ token: "", user: null })));
    expect(new KeychainSessionStore(file, safe).load()).toBeNull();
  });

  it("does not read the file while encryption is unavailable", () => {
    new KeychainSessionStore(file, fakeSafeStorage(true)).save(SESSION);
    expect(new KeychainSessionStore(file, fakeSafeStorage(false)).load()).toBeNull();
  });
});

describe("removeLegacySimulatedAccount", () => {
  it("deletes the demo account the simulated adapter left behind", () => {
    const legacy = join(dir, "account.json");
    writeFileSync(legacy, JSON.stringify({ user: { email: "diego@nw.pe", name: "Diego Paz" } }));
    removeLegacySimulatedAccount(dir);
    expect(existsSync(legacy)).toBe(false);
  });

  it("is fine when there is nothing to delete", () => {
    expect(() => removeLegacySimulatedAccount(dir)).not.toThrow();
  });
});
