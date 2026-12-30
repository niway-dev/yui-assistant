import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type {
  FreeSessionsLedger,
  LedgerEntry,
} from "@invisible-assistant/overlay-core/free-sessions";

export const FREE_SESSIONS_FILENAME = "free-sessions.json";

/**
 * The free-sessions ledger in `<userData>/free-sessions.json`, main process
 * only (ADR-0095). Reads and writes are synchronous and atomic (temp file then
 * rename), like `KeychainSessionStore.save`, so two answers starting together
 * or a quit cannot interleave a write.
 *
 * A missing or corrupt file starts empty with `introducedAt` set to now and is
 * written back. A failed write keeps the ledger in memory and logs; no method
 * throws at its caller. The file holds no email, name, title or token.
 */
export class FreeSessionsLedgerStore {
  private readonly filePath: string;
  private ledger: FreeSessionsLedger | null = null;

  constructor(
    userData: string,
    private readonly now: () => number = Date.now,
  ) {
    this.filePath = join(userData, FREE_SESSIONS_FILENAME);
  }

  load(): FreeSessionsLedger {
    if (this.ledger !== null) return this.ledger;
    const fromDisk = readLedger(this.filePath);
    if (fromDisk !== null) {
      this.ledger = fromDisk;
      return fromDisk;
    }
    const fresh: FreeSessionsLedger = { version: 1, introducedAt: this.now(), entries: [] };
    this.ledger = fresh;
    this.write(fresh);
    return fresh;
  }

  save(ledger: FreeSessionsLedger): void {
    this.ledger = ledger;
    this.write(ledger);
  }

  private write(ledger: FreeSessionsLedger): void {
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      const tmpPath = `${this.filePath}.tmp`;
      writeFileSync(tmpPath, JSON.stringify(normalizeLedger(ledger)));
      renameSync(tmpPath, this.filePath);
    } catch (error) {
      console.warn("free-sessions: could not write the ledger; keeping it in memory", error);
    }
  }
}

function readLedger(filePath: string): FreeSessionsLedger | null {
  let raw: string;
  try {
    raw = readFileSync(filePath, "utf8");
  } catch {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  return parseLedger(parsed);
}

function parseLedger(value: unknown): FreeSessionsLedger | null {
  if (typeof value !== "object" || value === null) return null;
  const file = value as Record<string, unknown>;
  if (file.version !== 1) return null;
  if (typeof file.introducedAt !== "number" || !Number.isFinite(file.introducedAt)) return null;
  if (!Array.isArray(file.entries)) return null;
  const seen = new Set<string>();
  const entries: LedgerEntry[] = [];
  for (const candidate of file.entries) {
    const entry = parseEntry(candidate);
    if (entry === null || seen.has(entry.sessionId)) return null;
    seen.add(entry.sessionId);
    entries.push(entry);
  }
  return { version: 1, introducedAt: file.introducedAt, entries };
}

function parseEntry(value: unknown): LedgerEntry | null {
  if (typeof value !== "object" || value === null) return null;
  const entry = value as Record<string, unknown>;
  if (typeof entry.sessionId !== "string" || entry.sessionId.length === 0) return null;
  if (entry.to === "local") return { sessionId: entry.sessionId, to: "local" };
  if (entry.to !== "account") return null;
  if (typeof entry.origin !== "string" || entry.origin.length === 0) return null;
  if (typeof entry.accountId !== "string" || entry.accountId.length === 0) return null;
  if (typeof entry.claimId !== "string" || entry.claimId.length === 0) return null;
  if (typeof entry.sent !== "boolean") return null;
  return {
    sessionId: entry.sessionId,
    to: "account",
    origin: entry.origin,
    accountId: entry.accountId,
    claimId: entry.claimId,
    sent: entry.sent,
  };
}

function normalizeLedger(ledger: FreeSessionsLedger): FreeSessionsLedger {
  return {
    version: 1,
    introducedAt: ledger.introducedAt,
    entries: ledger.entries.map(copyEntry),
  };
}

function copyEntry(entry: LedgerEntry): LedgerEntry {
  return entry.to === "local"
    ? { sessionId: entry.sessionId, to: "local" }
    : {
        sessionId: entry.sessionId,
        to: "account",
        origin: entry.origin,
        accountId: entry.accountId,
        claimId: entry.claimId,
        sent: entry.sent,
      };
}
