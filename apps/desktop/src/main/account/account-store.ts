import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { AccountEntitlements, AccountUser } from "@shared/types";

/** What the simulated adapter keeps across a relaunch: only a signed-in account. */
export interface PersistedAccount {
  user: AccountUser;
  entitlements: AccountEntitlements;
}

export interface AccountStore {
  load(): PersistedAccount | null;
  /** `null` forgets the account. */
  save(account: PersistedAccount | null): void;
}

/**
 * `userData/account.json`, written atomically (temp file, then rename).
 *
 * This file exists only for the SIMULATED adapter, so a relaunch keeps the demo
 * account. The real adapter will not use it: its session lives in the macOS
 * Keychain through Electron `safeStorage`, never in a plain JSON file.
 */
export class AccountFileStore implements AccountStore {
  constructor(private readonly filePath: string) {}

  load(): PersistedAccount | null {
    try {
      return parse(JSON.parse(readFileSync(this.filePath, "utf8")));
    } catch {
      // Missing, unreadable or corrupt: start signed out; the next change heals it.
      return null;
    }
  }

  save(account: PersistedAccount | null): void {
    try {
      if (account === null) {
        rmSync(this.filePath, { force: true });
        return;
      }
      mkdirSync(dirname(this.filePath), { recursive: true });
      const tmpPath = `${this.filePath}.tmp`;
      writeFileSync(tmpPath, JSON.stringify(account), "utf8");
      renameSync(tmpPath, this.filePath);
    } catch {
      // A failed write only costs the relaunch convenience of a simulated account.
    }
  }
}

const CLOUD_STATUSES = ["none", "trial", "trial-used", "active"] as const;

function parse(value: unknown): PersistedAccount | null {
  if (typeof value !== "object" || value === null) return null;
  const { user, entitlements } = value as Record<string, unknown>;
  if (typeof user !== "object" || user === null) return null;
  if (typeof entitlements !== "object" || entitlements === null) return null;
  const u = user as Record<string, unknown>;
  const cloud = (entitlements as Record<string, unknown>).cloud as
    | Record<string, unknown>
    | undefined;
  if (typeof u.email !== "string") return null;
  if (u.name !== null && typeof u.name !== "string") return null;
  if (!cloud || typeof cloud !== "object") return null;
  if (!(CLOUD_STATUSES as readonly unknown[]).includes(cloud.status)) return null;
  if (typeof cloud.questionsLeft !== "number" || typeof cloud.questionsIncluded !== "number") {
    return null;
  }
  if (cloud.renewsAt !== null && typeof cloud.renewsAt !== "number") return null;
  return {
    user: { email: u.email, name: u.name as string | null },
    entitlements: {
      cloud: {
        status: cloud.status as AccountEntitlements["cloud"]["status"],
        questionsLeft: cloud.questionsLeft,
        questionsIncluded: cloud.questionsIncluded,
        renewsAt: cloud.renewsAt as number | null,
      },
      pro: (entitlements as Record<string, unknown>).pro === true,
    },
  };
}
