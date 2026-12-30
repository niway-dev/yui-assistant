import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  parseAccountTrial,
  type AccountTrial,
} from "@invisible-assistant/overlay-core/free-sessions";
import type { AccountPlan, AccountUser } from "@shared/types";
import type { SafeStorageLike } from "../ai/credentials-store";

/**
 * What is kept between launches: the session token and the last good
 * user and plan, so an offline launch can still show who is signed in
 * (ADR-0054 leaves the offline policy open; this keeps the last snapshot).
 * `userId` and `trial` are main-process only (ADR-0095); both are optional so
 * a session stored before free sessions stay signed in with them unread.
 */
export interface StoredSession {
  token: string;
  user: AccountUser;
  plan: AccountPlan | null;
  /** Better Auth's `user.id`, never on `AccountUser`. */
  userId?: string;
  /** Last trial snapshot from `GET /api/v1/account`. */
  trial?: AccountTrial | null;
}

export interface SessionStore {
  /** `false` when this Mac cannot encrypt: the session then lives in memory only. */
  readonly persistent: boolean;
  load(): StoredSession | null;
  /** `null` forgets the session. */
  save(session: StoredSession | null): void;
}

/**
 * The session file for one web origin (`sessionFileName`): the whole session as
 * one `safeStorage` blob (the macOS Keychain holds the key), written atomically
 * (temp file, then rename). A token belongs to the server that issued it: a
 * development run (localhost, dev database) and a packaged build (askyui.app,
 * production database) share `userData`, so each origin gets its own file, and
 * the blob records its origin so a session is never loaded for, or sent to,
 * another server.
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
    private readonly origin: string,
  ) {}

  get persistent(): boolean {
    return this.safeStorage.isEncryptionAvailable();
  }

  load(): StoredSession | null {
    if (this.loadedFromMemory) return this.memory;
    if (!this.persistent) return null;
    try {
      const encrypted = readFileSync(this.filePath);
      return parseStored(JSON.parse(this.safeStorage.decryptString(encrypted)), this.origin);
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
      writeFileSync(
        tmpPath,
        this.safeStorage.encryptString(JSON.stringify({ origin: this.origin, ...session })),
      );
      renameSync(tmpPath, this.filePath);
    } catch {
      // A failed write only costs the relaunch convenience: the session still works in memory.
    }
  }
}

function parseStored(value: unknown, origin: string): StoredSession | null {
  if (typeof value !== "object" || value === null) return null;
  const {
    origin: storedOrigin,
    token,
    user,
    plan,
    userId,
    trial,
  } = value as Record<string, unknown>;
  if (storedOrigin !== origin) return null;
  if (typeof token !== "string" || token.length === 0) return null;
  if (typeof user !== "object" || user === null) return null;
  const u = user as Record<string, unknown>;
  if (typeof u.email !== "string") return null;
  if (u.name !== null && typeof u.name !== "string") return null;
  const parsedTrial = parseAccountTrial(trial);
  return {
    token,
    user: { email: u.email, name: u.name as string | null },
    plan: parsePlan(plan),
    ...(typeof userId === "string" && userId.length > 0 ? { userId } : {}),
    ...(parsedTrial !== null ? { trial: parsedTrial } : {}),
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
 * The session file name for a web origin: `account-askyui.app.enc`,
 * `account-localhost-3001.enc`. Only the host and port, so it is always a safe file name.
 */
export function sessionFileName(origin: string): string {
  const { hostname, port } = new URL(origin);
  const name = `${hostname}${port ? `-${port}` : ""}`.replace(/[^a-z0-9.-]/gi, "_");
  return `account-${name}.enc`;
}

/** For a build with no web origin: nobody can sign in, so nothing is kept. */
export const NO_SESSION_STORE: SessionStore = {
  persistent: false,
  load: () => null,
  save: () => {},
};

/**
 * Before per-origin files, every build kept its session in `userData/account.enc`, whichever server it
 * talked to, so the file can hold a token from either. Its origin is unknown, so it is deleted on
 * launch rather than guessed at: the person signs in once more in each build.
 */
export function removeLegacySharedSession(userData: string): void {
  try {
    rmSync(join(userData, "account.enc"), { force: true });
  } catch {
    // Not worth failing a launch over.
  }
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
