import { describe, expect, it } from "vitest";
import {
  ACCOUNT_FREE_SESSIONS,
  LOCAL_FREE_SESSIONS,
  charge,
  decideAccess,
  parseAccountTrial,
  type AccessDecision,
  type AccessInput,
  type FreeSessionsAccount,
  type FreeSessionsLedger,
  type LedgerEntry,
} from "./free-sessions";

const INTRODUCED_AT = 1_000_000;
const SESSION_AT = INTRODUCED_AT + 1_000;
const ORIGIN = "https://askyui.app";
const OTHER_ORIGIN = "http://localhost:3001";
const ACCOUNT_ID = "acct-ana";

function ledgerWith(entries: LedgerEntry[] = []): FreeSessionsLedger {
  return { version: 1, introducedAt: INTRODUCED_AT, entries };
}

function account(overrides: Partial<FreeSessionsAccount> = {}): FreeSessionsAccount {
  return {
    origin: ORIGIN,
    accountId: ACCOUNT_ID,
    trial: { included: 5, claimIds: [], enforcement: "soft" },
    ...overrides,
  };
}

function decide(overrides: Partial<AccessInput> = {}): AccessDecision {
  return decideAccess({
    sessionId: "session-1",
    sessionStartedAt: SESSION_AT,
    ledger: ledgerWith(),
    account: null,
    canSignIn: true,
    hasLicense: false,
    ...overrides,
  });
}

function local(sessionId: string): LedgerEntry {
  return { sessionId, to: "local" };
}

function localSessions(count: number): LedgerEntry[] {
  return Array.from({ length: count }, (_, index) => local(`local-${index + 1}`));
}

function accountEntry(
  sessionId: string,
  claimId: string,
  overrides: Partial<Extract<LedgerEntry, { to: "account" }>> = {},
): Extract<LedgerEntry, { to: "account" }> {
  return {
    sessionId,
    to: "account",
    origin: ORIGIN,
    accountId: ACCOUNT_ID,
    claimId,
    sent: false,
    ...overrides,
  };
}

function claimIds(prefix: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => `${prefix}-${index + 1}`);
}

describe("decideAccess", () => {
  it("allows and charges nothing when the build cannot sign in", () => {
    expect(decide({ canSignIn: false })).toEqual({
      allowed: true,
      charge: null,
      exhausted: false,
    });
    expect(
      decide({
        canSignIn: false,
        ledger: ledgerWith(localSessions(LOCAL_FREE_SESSIONS)),
        account: null,
      }),
    ).toEqual({ allowed: true, charge: null, exhausted: false });
  });

  it("never counts a session that started before the ledger existed", () => {
    const ledger = ledgerWith(localSessions(LOCAL_FREE_SESSIONS));

    expect(decide({ ledger, sessionStartedAt: INTRODUCED_AT - 1 })).toEqual({
      allowed: true,
      charge: null,
      exhausted: false,
    });
    expect(decide({ ledger, sessionStartedAt: INTRODUCED_AT })).toEqual({
      allowed: false,
      refusal: "sign-in-required",
    });
  });

  it("allows a session already in the ledger without charging it again", () => {
    const ledger = ledgerWith([...localSessions(LOCAL_FREE_SESSIONS), local("session-1")]);

    expect(decide({ ledger, sessionId: "session-1" })).toEqual({
      allowed: true,
      charge: null,
      exhausted: false,
    });
  });

  it("allows a licensed account without charging anything", () => {
    expect(
      decide({
        hasLicense: true,
        ledger: ledgerWith(localSessions(LOCAL_FREE_SESSIONS)),
        account: account({
          trial: { included: 5, claimIds: claimIds("server", 5), enforcement: "hard" },
        }),
      }),
    ).toEqual({ allowed: true, charge: null, exhausted: false });
  });

  it("spends the 3 local sessions first, signed out or signed in", () => {
    expect(decide()).toEqual({ allowed: true, charge: { to: "local" }, exhausted: false });

    for (let used = 0; used < LOCAL_FREE_SESSIONS; used += 1) {
      expect(
        decide({
          ledger: ledgerWith(localSessions(used)),
          account: account(),
        }),
      ).toEqual({ allowed: true, charge: { to: "local" }, exhausted: false });
    }
  });

  it("refuses a signed-out person after the 3 local sessions", () => {
    expect(
      decide({
        ledger: ledgerWith(localSessions(LOCAL_FREE_SESSIONS)),
        account: null,
      }),
    ).toEqual({ allowed: false, refusal: "sign-in-required" });
  });

  it("allows when signed in but the account id or trial was never read", () => {
    expect(
      decide({
        ledger: ledgerWith(localSessions(LOCAL_FREE_SESSIONS)),
        account: account({ trial: null }),
      }),
    ).toEqual({
      allowed: true,
      charge: { to: "account", origin: ORIGIN, accountId: ACCOUNT_ID },
      exhausted: false,
    });

    expect(
      decide({
        ledger: ledgerWith(localSessions(LOCAL_FREE_SESSIONS)),
        account: account({ accountId: null }),
      }),
    ).toEqual({ allowed: true, charge: null, exhausted: false });

    expect(
      decide({
        ledger: ledgerWith(localSessions(LOCAL_FREE_SESSIONS)),
        account: account({ accountId: null, trial: null }),
      }),
    ).toEqual({ allowed: true, charge: null, exhausted: false });
  });

  it("allows and charges the account while fewer than 5 claims are used", () => {
    expect(
      decide({
        ledger: ledgerWith(localSessions(LOCAL_FREE_SESSIONS)),
        account: account({
          trial: { included: 5, claimIds: claimIds("server", 4), enforcement: "hard" },
        }),
      }),
    ).toEqual({
      allowed: true,
      charge: { to: "account", origin: ORIGIN, accountId: ACCOUNT_ID },
      exhausted: false,
    });
  });

  it("adds distinct server and unsent claims up to the limit", () => {
    const ledger = ledgerWith([
      ...localSessions(LOCAL_FREE_SESSIONS),
      accountEntry("session-a", "unsent-1"),
      accountEntry("session-b", "unsent-2"),
    ]);
    const withEnforcement = (enforcement: "soft" | "hard") =>
      decide({
        ledger,
        account: account({
          trial: { included: 5, claimIds: claimIds("server", 3), enforcement },
        }),
      });

    expect(withEnforcement("soft")).toEqual({ allowed: true, charge: null, exhausted: true });
    expect(withEnforcement("hard")).toEqual({ allowed: false, refusal: "trial-exhausted" });
  });

  it("charges nothing for an exempt session while local sessions remain", () => {
    const free = { allowed: true, charge: null, exhausted: false };

    expect(decide({ sessionStartedAt: INTRODUCED_AT - 1 })).toEqual(free);
    expect(decide({ ledger: ledgerWith([local("session-1")]) })).toEqual(free);
    expect(decide({ hasLicense: true })).toEqual(free);
  });

  it("counts a claim present on the server and unsent locally only once", () => {
    expect(
      decide({
        ledger: ledgerWith([
          ...localSessions(LOCAL_FREE_SESSIONS),
          accountEntry("session-old", "shared-claim"),
        ]),
        account: account({
          trial: {
            included: 5,
            claimIds: ["shared-claim", "server-2", "server-3", "server-4"],
            enforcement: "hard",
          },
        }),
      }),
    ).toEqual({
      allowed: true,
      charge: { to: "account", origin: ORIGIN, accountId: ACCOUNT_ID },
      exhausted: false,
    });
  });

  it("ignores sent entries that the server did not return", () => {
    expect(
      decide({
        ledger: ledgerWith([
          ...localSessions(LOCAL_FREE_SESSIONS),
          accountEntry("session-old", "sent-claim", { sent: true }),
        ]),
        account: account({
          trial: { included: 5, claimIds: [], enforcement: "hard" },
        }),
      }),
    ).toEqual({
      allowed: true,
      charge: { to: "account", origin: ORIGIN, accountId: ACCOUNT_ID },
      exhausted: false,
    });
  });

  it("starts a second account at 0 and never counts another account or origin", () => {
    const spent = account({
      trial: { included: 5, claimIds: claimIds("spent", 5), enforcement: "hard" },
    });
    const unsentForAna = Array.from({ length: ACCOUNT_FREE_SESSIONS }, (_, index) =>
      accountEntry(`ana-${index + 1}`, `ana-claim-${index + 1}`),
    );
    const unsentForOtherAccount = Array.from({ length: ACCOUNT_FREE_SESSIONS }, (_, index) =>
      accountEntry(`otro-${index + 1}`, `otro-claim-${index + 1}`, { accountId: "acct-otro" }),
    );
    const unsentForOtherOrigin = Array.from({ length: ACCOUNT_FREE_SESSIONS }, (_, index) =>
      accountEntry(`dev-${index + 1}`, `dev-claim-${index + 1}`, { origin: OTHER_ORIGIN }),
    );
    const ledger = ledgerWith([
      ...localSessions(LOCAL_FREE_SESSIONS),
      ...unsentForAna,
      ...unsentForOtherAccount,
      ...unsentForOtherOrigin,
    ]);

    expect(decide({ ledger, account: spent })).toEqual({
      allowed: false,
      refusal: "trial-exhausted",
    });
    expect(
      decide({
        ledger,
        account: account({
          trial: { included: 5, claimIds: [], enforcement: "hard" },
        }),
      }),
    ).toEqual({ allowed: false, refusal: "trial-exhausted" });

    expect(
      decide({
        ledger,
        account: account({ accountId: "acct-beto" }),
      }),
    ).toEqual({
      allowed: true,
      charge: { to: "account", origin: ORIGIN, accountId: "acct-beto" },
      exhausted: false,
    });

    expect(
      decide({
        ledger: ledgerWith([...localSessions(LOCAL_FREE_SESSIONS), ...unsentForOtherOrigin]),
        account: account({
          trial: { included: 5, claimIds: [], enforcement: "hard" },
        }),
      }),
    ).toEqual({
      allowed: true,
      charge: { to: "account", origin: ORIGIN, accountId: ACCOUNT_ID },
      exhausted: false,
    });
  });

  it("allows with exhausted set and charges nothing when soft", () => {
    expect(
      decide({
        ledger: ledgerWith(localSessions(LOCAL_FREE_SESSIONS)),
        account: account({
          trial: { included: 5, claimIds: claimIds("server", 5), enforcement: "soft" },
        }),
      }),
    ).toEqual({ allowed: true, charge: null, exhausted: true });
  });

  it("refuses trial-exhausted when hard", () => {
    expect(
      decide({
        ledger: ledgerWith(localSessions(LOCAL_FREE_SESSIONS)),
        account: account({
          trial: { included: 5, claimIds: claimIds("server", 5), enforcement: "hard" },
        }),
      }),
    ).toEqual({ allowed: false, refusal: "trial-exhausted" });
  });

  it("signing in at 1 of 3 still gives 8 sessions in total", () => {
    let ledger = ledgerWith([local("session-1")]);
    const trial = {
      included: 5 as const,
      claimIds: [] as string[],
      enforcement: "hard" as const,
    };
    const charges: string[] = [];

    for (let index = 2; index <= 9; index += 1) {
      const sessionId = `session-${index}`;
      const decision = decide({
        sessionId,
        ledger,
        account: account({ trial }),
      });
      if (decision.allowed) {
        charges.push(decision.charge?.to ?? "none");
        if (decision.charge !== null) {
          ledger = charge(ledger, decision.charge, sessionId, `claim-${index}`);
        }
      } else {
        charges.push(decision.refusal);
      }
    }

    expect(charges).toEqual([
      "local",
      "local",
      "account",
      "account",
      "account",
      "account",
      "account",
      "trial-exhausted",
    ]);
    expect(ledger.entries).toHaveLength(LOCAL_FREE_SESSIONS + ACCOUNT_FREE_SESSIONS);
    expect(ledger.entries.filter((entry) => entry.to === "local")).toHaveLength(
      LOCAL_FREE_SESSIONS,
    );
    expect(ledger.entries.filter((entry) => entry.to === "account")).toHaveLength(
      ACCOUNT_FREE_SESSIONS,
    );
    expect(charges.filter((charge) => charge !== "trial-exhausted")).toHaveLength(
      LOCAL_FREE_SESSIONS + ACCOUNT_FREE_SESSIONS - 1,
    );
  });
});

describe("charge", () => {
  it("adds a local entry without mutating the ledger it was given", () => {
    const before = ledgerWith();
    const after = charge(before, { to: "local" }, "session-1", "claim-unused");

    expect(before.entries).toEqual([]);
    expect(after.entries).toEqual([{ sessionId: "session-1", to: "local" }]);
  });

  it("adds an unsent account entry with its claim id", () => {
    const after = charge(
      ledgerWith(),
      { to: "account", origin: ORIGIN, accountId: ACCOUNT_ID },
      "session-1",
      "claim-1",
    );

    expect(after.entries).toEqual([
      {
        sessionId: "session-1",
        to: "account",
        origin: ORIGIN,
        accountId: ACCOUNT_ID,
        claimId: "claim-1",
        sent: false,
      },
    ]);
  });

  it("charging twice adds one entry and keeps the first charge", () => {
    const once = charge(ledgerWith(), { to: "local" }, "session-1", "claim-1");
    const twice = charge(
      once,
      { to: "account", origin: ORIGIN, accountId: ACCOUNT_ID },
      "session-1",
      "claim-2",
    );

    expect(twice.entries).toEqual([{ sessionId: "session-1", to: "local" }]);
    expect(twice).toBe(once);
  });
});

describe("parseAccountTrial", () => {
  it("keeps a valid trial, dropping duplicate claim ids", () => {
    expect(
      parseAccountTrial({
        included: 5,
        claimIds: ["claim-1", "claim-1", "claim-2"],
        enforcement: "soft",
      }),
    ).toEqual({ included: 5, claimIds: ["claim-1", "claim-2"], enforcement: "soft" });
    expect(parseAccountTrial({ included: 5, claimIds: [], enforcement: "hard" })).toEqual({
      included: 5,
      claimIds: [],
      enforcement: "hard",
    });
  });

  it.each([
    ["not an object", null],
    ["the wrong included count", { included: 3, claimIds: [], enforcement: "soft" }],
    ["claim ids not an array", { included: 5, claimIds: "x", enforcement: "soft" }],
    ["an empty claim id", { included: 5, claimIds: [""], enforcement: "soft" }],
    ["a non-string claim id", { included: 5, claimIds: [7], enforcement: "soft" }],
    ["an unknown enforcement", { included: 5, claimIds: [], enforcement: "block" }],
  ])("returns null for %s", (_label, value) => {
    expect(parseAccountTrial(value)).toBeNull();
  });
});
