import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AccountTrial, LedgerEntry } from "@invisible-assistant/overlay-core/free-sessions";
import type { AccountSnapshot, FreeSessionsView } from "@shared/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountService, AccountTrialIdentity } from "../account/account-service";
import { FreeSessionsService } from "./free-sessions-service";
import { FREE_SESSIONS_FILENAME, FreeSessionsLedgerStore } from "./ledger-store";

const ORIGIN = "https://askyui.app";
const OTHER_ORIGIN = "http://localhost:3001";
const NOW = 1_000_000;
const SESSION_AT = NOW + 1_000;
const ACCOUNT_ID = "acct-ana";

function trial(overrides: Partial<AccountTrial> = {}): AccountTrial {
  return { included: 5, claimIds: [], enforcement: "soft", ...overrides };
}

function makeAccount(overrides: Partial<AccountTrialIdentity> = {}): AccountTrialIdentity {
  return {
    origin: ORIGIN,
    accountId: ACCOUNT_ID,
    trial: trial(),
    ...overrides,
  };
}

interface FakeAccount {
  service: Pick<AccountService, "trialAccount" | "onChange" | "onTrialChange" | "refresh">;
  refresh: ReturnType<typeof vi.fn>;
  setIdentity(next: AccountTrialIdentity | null): void;
}

function fakeAccount(initial: AccountTrialIdentity | null = null): FakeAccount {
  let identity = initial;
  const snapshotListeners = new Set<(snapshot: AccountSnapshot) => void>();
  const trialListeners = new Set<() => void>();
  const refresh = vi.fn(async () => {});
  const service: FakeAccount["service"] = {
    trialAccount: () => identity,
    refresh,
    onChange: (listener) => {
      snapshotListeners.add(listener);
      return () => snapshotListeners.delete(listener);
    },
    onTrialChange: (listener) => {
      trialListeners.add(listener);
      return () => trialListeners.delete(listener);
    },
  };
  return {
    service,
    refresh,
    setIdentity(next) {
      identity = next;
      for (const listener of trialListeners) listener();
      for (const listener of snapshotListeners) {
        listener({ state: { status: "signed-out", lastFailure: null }, canKeepSignIn: true });
      }
    },
  };
}

let dir: string;
let ledgerPath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "yui-free-sessions-service-"));
  ledgerPath = join(dir, FREE_SESSIONS_FILENAME);
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

function seed(entries: LedgerEntry[], introducedAt = NOW): void {
  new FreeSessionsLedgerStore(dir, () => NOW).save({ version: 1, introducedAt, entries });
}

const LOCAL_THREE: LedgerEntry[] = [
  { sessionId: "a", to: "local" },
  { sessionId: "b", to: "local" },
  { sessionId: "c", to: "local" },
];

function build(
  options: {
    account?: AccountTrialIdentity | null;
    canSignIn?: boolean;
  } = {},
): {
  ledger: FreeSessionsLedgerStore;
  account: FakeAccount;
  service: FreeSessionsService;
} {
  const ledger = new FreeSessionsLedgerStore(dir, () => NOW);
  const account = fakeAccount(options.account ?? null);
  const claims = Array.from({ length: 50 }, (_, i) => `claim-${i + 1}`);
  let nextClaim = 0;
  const service = new FreeSessionsService({
    ledger,
    account: account.service,
    canSignIn: options.canSignIn ?? true,
    newClaimId: () => claims[nextClaim++] ?? `claim-${nextClaim}`,
  });
  return { ledger, account, service };
}

function session(id: string, startedAt = SESSION_AT) {
  return { sessionId: id, startedAt };
}

function spend(service: FreeSessionsService, id: string, startedAt = SESSION_AT): void {
  const check = service.check(session(id, startedAt));
  expect(check.ok).toBe(true);
  if (check.ok) check.charge();
}

describe("FreeSessionsService — checking and charging", () => {
  it("starts empty and open, then charges the 3 local sessions once each", () => {
    const { service, account } = build();
    expect(service.getView()).toEqual({
      local: { used: 0, included: 3 },
      account: null,
      enforcement: "soft",
      next: "open",
      canSignIn: true,
    });

    spend(service, "s1");
    spend(service, "s2");
    spend(service, "s3");
    // Charging the same session again adds nothing.
    spend(service, "s3");

    expect(service.getView()).toMatchObject({
      local: { used: 3, included: 3 },
      account: null,
      next: "sign-in-required",
    });
    expect(account.refresh).not.toHaveBeenCalled();
    expect(service.check(session("s4"))).toEqual({ ok: false, code: "sign-in-required" });
  });

  it("two checks for one session — two asks at once, or an ask with a recap — charge once", () => {
    const { service, ledger } = build();
    const ask = service.check(session("s1"));
    const recap = service.check(session("s1"));
    expect(ask.ok).toBe(true);
    expect(recap.ok).toBe(true);
    if (ask.ok) ask.charge();
    if (recap.ok) recap.charge();
    expect(ledger.load().entries).toEqual([{ sessionId: "s1", to: "local" }]);

    const nextAsk = service.check(session("s2"));
    const nextRecap = service.check(session("s2"));
    if (nextAsk.ok) nextAsk.charge();
    if (nextRecap.ok) nextRecap.charge();
    expect(ledger.load().entries).toHaveLength(2);
  });

  it("feeds the 5 account sessions after the local 3 and marks soft exhaustion", () => {
    const { service, ledger, account } = build({ account: makeAccount() });
    spend(service, "s1");
    spend(service, "s2");
    spend(service, "s3");
    for (let i = 4; i <= 8; i++) spend(service, `s${i}`);

    expect(ledger.load().entries).toHaveLength(8);
    expect(ledger.load().entries.filter((entry) => entry.to === "local")).toHaveLength(3);
    expect(ledger.load().entries.filter((entry) => entry.to === "account")).toHaveLength(5);
    expect(account.refresh).toHaveBeenCalledTimes(5);
    expect(service.getView()).toEqual({
      local: { used: 3, included: 3 },
      account: { used: 5, included: 5 },
      enforcement: "soft",
      next: "soft-exhausted",
      canSignIn: true,
    });

    // Soft: the 9th is allowed and charges nothing; the view keeps saying soft-exhausted.
    const ninth = service.check(session("s9"));
    expect(ninth.ok).toBe(true);
    if (ninth.ok) ninth.charge();
    expect(ledger.load().entries).toHaveLength(8);
    expect(service.getView().next).toBe("soft-exhausted");
  });

  it("refuses trial-exhausted when the server says hard", () => {
    seed(LOCAL_THREE);
    const { service } = build({
      account: makeAccount({
        trial: trial({
          enforcement: "hard",
          claimIds: ["c1", "c2", "c3", "c4", "c5"],
        }),
      }),
    });

    expect(service.check(session("s4"))).toEqual({ ok: false, code: "trial-exhausted" });
    expect(service.getView()).toMatchObject({ enforcement: "hard", next: "trial-exhausted" });
  });

  it("never refuses nor charges in a build with no web origin", () => {
    const { service, ledger } = build({ canSignIn: false });
    for (let i = 1; i <= 10; i++) {
      const check = service.check(session(`s${i}`));
      expect(check.ok).toBe(true);
      if (check.ok) check.charge();
    }
    expect(ledger.load().entries).toEqual([]);
    expect(service.getView()).toEqual({
      local: { used: 0, included: 3 },
      account: null,
      enforcement: "soft",
      next: "open",
      canSignIn: false,
    });
  });

  it("a session started before the ledger was introduced is free and never refused", () => {
    seed(LOCAL_THREE, NOW);
    const { service, ledger } = build();
    expect(service.getView().next).toBe("sign-in-required");

    const old = service.check({ sessionId: "before", startedAt: NOW - 1 });
    expect(old.ok).toBe(true);
    if (old.ok) old.charge();
    expect(ledger.load().entries).toHaveLength(3);
    expect(service.getView().next).toBe("sign-in-required");
  });

  it("allows a signed-in account whose trial was never read and charges when its id is known", () => {
    seed(LOCAL_THREE);
    const withId = build({ account: makeAccount({ trial: null }) });
    spend(withId.service, "s4");
    expect(withId.ledger.load().entries.at(-1)).toMatchObject({
      sessionId: "s4",
      to: "account",
      origin: ORIGIN,
      accountId: ACCOUNT_ID,
      claimId: "claim-1",
      sent: false,
    });
    expect(withId.account.refresh).toHaveBeenCalledTimes(1);
    expect(withId.service.getView().next).toBe("open");
    expect(withId.service.getView().account).toBeNull();

    seed(LOCAL_THREE);
    const withoutId = build({ account: makeAccount({ accountId: null, trial: null }) });
    spend(withoutId.service, "s4");
    expect(withoutId.ledger.load().entries).toHaveLength(3);
    expect(withoutId.account.refresh).not.toHaveBeenCalled();
    expect(withoutId.service.getView().account).toBeNull();
  });

  it("keeps the charge target fixed when signing out or switching account during an answer", () => {
    seed(LOCAL_THREE);
    const { service, ledger, account } = build({ account: makeAccount() });
    const check = service.check(session("s4"));
    expect(check.ok).toBe(true);

    account.setIdentity(makeAccount({ accountId: "acct-bob", origin: OTHER_ORIGIN }));
    if (check.ok) check.charge();

    expect(ledger.load().entries.at(-1)).toMatchObject({
      sessionId: "s4",
      to: "account",
      origin: ORIGIN,
      accountId: ACCOUNT_ID,
      claimId: "claim-1",
      sent: false,
    });
  });

  it("counts a claim present both on the server and unsent once, and another account starts at 0", () => {
    seed([
      ...LOCAL_THREE,
      {
        sessionId: "s4",
        to: "account",
        origin: ORIGIN,
        accountId: ACCOUNT_ID,
        claimId: "claim-2",
        sent: false,
      },
    ]);
    const { service, account } = build({
      account: makeAccount({ trial: trial({ claimIds: ["claim-1", "claim-2"] }) }),
    });
    expect(service.getView().account).toEqual({ used: 2, included: 5 });

    account.setIdentity(makeAccount({ accountId: "acct-bob", trial: trial({ claimIds: [] }) }));
    expect(service.getView().account).toEqual({ used: 0, included: 5 });
    expect(service.getView().next).toBe("open");
  });

  it("keeps a completed account charge even when the server already has 5 claims after a switch", () => {
    seed(LOCAL_THREE);
    const { service, ledger, account } = build({
      account: makeAccount({ trial: trial({ claimIds: ["c1", "c2", "c3", "c4"] }) }),
    });
    spend(service, "s4");
    account.setIdentity(makeAccount({ accountId: "acct-bob", trial: trial({ claimIds: [] }) }));
    expect(ledger.load().entries.at(-1)).toMatchObject({
      accountId: ACCOUNT_ID,
      claimId: "claim-1",
      sent: false,
    });
    expect(service.getView().account).toEqual({ used: 0, included: 5 });
  });

  it("never throws when the ledger cannot be written, and keeps the value in memory", () => {
    const blocker = join(dir, "blocker");
    writeFileSync(blocker, "not a directory");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const ledger = new FreeSessionsLedgerStore(join(blocker, "userData"), () => NOW);
    const account = fakeAccount(makeAccount());
    const service = new FreeSessionsService({
      ledger,
      account: account.service,
      canSignIn: true,
      newClaimId: () => "claim-1",
    });

    expect(() => {
      const check = service.check(session("s1"));
      if (check.ok) check.charge();
    }).not.toThrow();
    expect(warn).toHaveBeenCalled();
    expect(service.getView().local.used).toBe(1);
    expect(ledger.load().entries).toHaveLength(1);
  });

  it("publishes changed views only, without claim or account ids", () => {
    const { service } = build();
    const views: FreeSessionsView[] = [];
    const off = service.onChange((view) => views.push(view));
    spend(service, "s1");
    spend(service, "s1");
    spend(service, "s2");
    expect(views).toEqual([
      {
        local: { used: 1, included: 3 },
        account: null,
        enforcement: "soft",
        next: "open",
        canSignIn: true,
      },
      {
        local: { used: 2, included: 3 },
        account: null,
        enforcement: "soft",
        next: "open",
        canSignIn: true,
      },
    ]);
    off();
    spend(service, "s3");
    expect(views).toHaveLength(2);
    expect(JSON.stringify(service.getView())).not.toContain(ACCOUNT_ID);
    expect(JSON.stringify(service.getView())).not.toContain("claim-");
  });

  it("marks accepted claims sent, filters by origin and account, and sign-out leaves the ledger alone", () => {
    seed([
      ...LOCAL_THREE,
      {
        sessionId: "s4",
        to: "account",
        origin: ORIGIN,
        accountId: ACCOUNT_ID,
        claimId: "c1",
        sent: false,
      },
      {
        sessionId: "s5",
        to: "account",
        origin: OTHER_ORIGIN,
        accountId: ACCOUNT_ID,
        claimId: "c2",
        sent: false,
      },
    ]);
    const { service, ledger, account } = build({ account: makeAccount() });
    expect(service.unsentClaims(ORIGIN, ACCOUNT_ID)).toEqual(["c1"]);
    expect(service.unsentClaims(OTHER_ORIGIN, ACCOUNT_ID)).toEqual(["c2"]);
    expect(service.unsentClaims(ORIGIN, "acct-bob")).toEqual([]);

    const before = readFileSync(ledgerPath, "utf8");
    account.setIdentity(null);
    expect(readFileSync(ledgerPath, "utf8")).toBe(before);
    expect(service.getView().next).toBe("sign-in-required");

    service.markClaimsSent(ORIGIN, ACCOUNT_ID, ["c1"]);
    expect(ledger.load().entries[3]).toMatchObject({ claimId: "c1", sent: true });
    expect(ledger.load().entries[4]).toMatchObject({ claimId: "c2", sent: false });
    expect(service.unsentClaims(ORIGIN, ACCOUNT_ID)).toEqual([]);
    expect(service.unsentClaims(OTHER_ORIGIN, ACCOUNT_ID)).toEqual(["c2"]);
  });
});
