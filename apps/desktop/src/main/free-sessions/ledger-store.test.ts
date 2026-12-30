import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FreeSessionsLedger } from "@invisible-assistant/overlay-core/free-sessions";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FREE_SESSIONS_FILENAME, FreeSessionsLedgerStore } from "./ledger-store";

const ORIGIN = "https://askyui.app";
const NOW = 1_700_000_000_000;

const LEDGER: FreeSessionsLedger = {
  version: 1,
  introducedAt: 1_699_000_000_000,
  entries: [
    { sessionId: "session-1", to: "local" },
    {
      sessionId: "session-2",
      to: "account",
      origin: ORIGIN,
      accountId: "acct-ana",
      claimId: "claim-1",
      sent: false,
    },
    {
      sessionId: "session-3",
      to: "account",
      origin: ORIGIN,
      accountId: "acct-ana",
      claimId: "claim-2",
      sent: true,
    },
  ],
};

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "yui-free-sessions-"));
  file = join(dir, FREE_SESSIONS_FILENAME);
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe("FreeSessionsLedgerStore", () => {
  it("round-trips the ledger through free-sessions.json", () => {
    const store = new FreeSessionsLedgerStore(dir, () => NOW);
    store.save(LEDGER);

    expect(readdirSync(dir)).toEqual([FREE_SESSIONS_FILENAME]);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(LEDGER);
    expect(new FreeSessionsLedgerStore(dir, () => NOW).load()).toEqual(LEDGER);
  });

  it("starts empty at now and writes the file when it is missing", () => {
    const store = new FreeSessionsLedgerStore(dir, () => NOW);

    expect(store.load()).toEqual({ version: 1, introducedAt: NOW, entries: [] });
    expect(existsSync(file)).toBe(true);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      version: 1,
      introducedAt: NOW,
      entries: [],
    });
    expect(new FreeSessionsLedgerStore(dir, () => NOW + 1).load()).toEqual({
      version: 1,
      introducedAt: NOW,
      entries: [],
    });
  });

  it.each([
    ["invalid JSON", "{ not json"],
    ["a non-object", "null"],
    ["a wrong version", JSON.stringify({ version: 2, introducedAt: NOW, entries: [] })],
    ["a non-finite introducedAt", JSON.stringify({ version: 1, introducedAt: null, entries: [] })],
    [
      "a malformed entry",
      JSON.stringify({
        version: 1,
        introducedAt: NOW,
        entries: [{ sessionId: "s", to: "account" }],
      }),
    ],
    [
      "a duplicate session",
      JSON.stringify({
        version: 1,
        introducedAt: NOW,
        entries: [
          { sessionId: "s", to: "local" },
          { sessionId: "s", to: "local" },
        ],
      }),
    ],
  ])("starts empty at now and overwrites %s", (_label, raw) => {
    writeFileSync(file, raw);

    const store = new FreeSessionsLedgerStore(dir, () => NOW);

    expect(store.load()).toEqual({ version: 1, introducedAt: NOW, entries: [] });
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      version: 1,
      introducedAt: NOW,
      entries: [],
    });
  });

  it("keeps the ledger in memory and logs when the file cannot be written", () => {
    const blocker = join(dir, "not-a-directory");
    writeFileSync(blocker, "x");
    const unwritableUserData = join(blocker, "userData");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const store = new FreeSessionsLedgerStore(unwritableUserData, () => NOW);

    expect(store.load()).toEqual({ version: 1, introducedAt: NOW, entries: [] });
    expect(warn).toHaveBeenCalledTimes(1);

    const updated: FreeSessionsLedger = {
      version: 1,
      introducedAt: NOW,
      entries: [{ sessionId: "session-1", to: "local" }],
    };
    expect(() => store.save(updated)).not.toThrow();
    expect(store.load()).toEqual(updated);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  // chmod cannot make a file unreadable on Windows or for root.
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "never overwrites a file it cannot read",
    () => {
      new FreeSessionsLedgerStore(dir, () => NOW).save(LEDGER);
      chmodSync(file, 0o000);
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const store = new FreeSessionsLedgerStore(dir, () => NOW);

      expect(store.load()).toEqual({ version: 1, introducedAt: NOW, entries: [] });
      store.save({ version: 1, introducedAt: NOW, entries: [] });
      expect(warn).toHaveBeenCalledTimes(1);

      chmodSync(file, 0o600);
      expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(LEDGER);
    },
  );

  it("writes no email, name, title, token or extra field", () => {
    const withExtras = {
      version: 1,
      introducedAt: NOW,
      email: "ana@example.com",
      entries: [
        {
          sessionId: "session-1",
          to: "account",
          origin: ORIGIN,
          accountId: "acct-ana",
          claimId: "claim-1",
          sent: false,
          email: "ana@example.com",
          name: "Ana Quispe",
          title: "Q3 review",
          token: "tok_SECRET",
        },
      ],
    } as unknown as FreeSessionsLedger;

    new FreeSessionsLedgerStore(dir, () => NOW).save(withExtras);

    const raw = readFileSync(file, "utf8");
    expect(raw).not.toContain("ana@example.com");
    expect(raw).not.toContain("Ana Quispe");
    expect(raw).not.toContain("Q3 review");
    expect(raw).not.toContain("tok_SECRET");
    expect(JSON.parse(raw)).toEqual({
      version: 1,
      introducedAt: NOW,
      entries: [
        {
          sessionId: "session-1",
          to: "account",
          origin: ORIGIN,
          accountId: "acct-ana",
          claimId: "claim-1",
          sent: false,
        },
      ],
    });
  });

  it("reads a valid ledger from a nested userData folder", () => {
    const nested = join(dir, "nested", "userData");
    mkdirSync(nested, { recursive: true });
    new FreeSessionsLedgerStore(nested, () => NOW).save(LEDGER);

    expect(new FreeSessionsLedgerStore(nested, () => NOW).load()).toEqual(LEDGER);
  });
});
