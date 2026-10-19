import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { AccountPlan, AccountUser } from "@shared/types";
import type { SafeStorageLike } from "../ai/credentials-store";

/**
 * What is kept between launches: the session token and the last good
 * user and plan, so an offline launch can still show who is signed in
 * (ADR-0054 leaves the offline policy open; this keeps the last snapshot).
 */
export interface StoredSession {
  token: string;
  user: AccountUser;
  plan: AccountPlan | null;
}

export interface SessionStore {
  /** `false` when this Mac cannot encrypt: the session then lives in memory only. */
  readonly persistent: boolean;
  load(): StoredSession | null;
  /** `null` forgets the session. */
  save(session: StoredSession | null): void;
}

/**
 * `userData/account.enc`: the whole session as one `safeStorage` blob (the
 * macOS Keychain holds the key), written atomically (temp file, then rename).
 *
 * When `safeStorage.isEncryptionAvailable()` is false the session is kept in
 * memory and never written, in any form (ADR-0051 §5): the person stays signed
 * in until they quit, and the snapshot says `canKeepSignIn: false` so the UI can
 * say why. Nothing here is ever plain text on disk.
 */
export class KeychainSessionStore implements SessionStore {
  private memory: StoredSession | null = null;
  private loadedFromMemory = false;

  constructor(
    private readonly filePath: string,
    private readonly safeStorage: SafeStorageLike,
  ) {}

  get persistent(): boolean {
    return this.safeStorage.isEncryptionAvailable();
  }

  load(): StoredSession | null {
    if (this.loadedFromMemory) return this.memory;
    if (!this.persistent) return null;
    try {
      const encrypted = readFileSync(this.filePath);
      return parseStored(JSON.parse(this.safeStorage.decryptString(encrypted)));
    } catch {
      // Missing, unreadable, from another Mac or corrupt: start signed out; the next sign-in heals it.
      return null;
    }
  }

  save(session: StoredSession | null): void {
    this.memory = session;
    this.loadedFromMemory = true;
    try {
      if (session === null) {
        rmSync(this.filePath, { force: true });
        return;
      }
      if (!this.persistent) return;
      mkdirSync(dirname(this.filePath), { recursive: true });
      const tmpPath = `${this.filePath}.tmp`;
      writeFileSync(tmpPath, this.safeStorage.encryptString(JSON.stringify(session)));
      renameSync(tmpPath, this.filePath);
    } catch {
      // A failed write only costs the relaunch convenience: the session still works in memory.
    }
  }
}

function parseStored(value: unknown): StoredSession | null {
  if (typeof value !== "object" || value === null) return null;
  const { token, user, plan } = value as Record<string, unknown>;
  if (typeof token !== "string" || token.length === 0) return null;
  if (typeof user !== "object" || user === null) return null;
  const u = user as Record<string, unknown>;
  if (typeof u.email !== "string") return null;
  if (u.name !== null && typeof u.name !== "string") return null;
  return {
    token,
    user: { email: u.email, name: u.name as string | null },
    plan: parsePlan(plan),
  };
}

function parsePlan(value: unknown): AccountPlan | null {
  if (typeof value !== "object" || value === null) return null;
  const { kind, status, trialEndsAt } = value as Record<string, unknown>;
  if (kind !== "license" && kind !== "cloud") return null;
  if (status !== "trial" && status !== "active" && status !== "canceled") return null;
  if (trialEndsAt !== null && typeof trialEndsAt !== "number") return null;
  return { kind, status, trialEndsAt };
}

/**
 * The simulated adapter kept a demo account in `userData/account.json`. It is
 * meaningless now and must never show up as a real sign-in, so the real
 * adapter deletes it on launch (idempotent: a missing file is fine).
 */
export function removeLegacySimulatedAccount(userData: string): void {
  try {
    rmSync(join(userData, "account.json"), { force: true });
  } catch {
    // Not worth failing a launch over.
  }
}
