import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountSnapshot } from "@shared/types";
import type { SafeStorageLike } from "../ai/credentials-store";
import type { TrialClaimPort } from "./account-service";
import type { BrowserSignIn, ExchangeResult } from "./browser-sign-in";
import { KeychainSessionStore, type SessionStore, type StoredSession } from "./session-store";
import { WAIT_BROWSER_MS, YuiAccountAdapter, type AccountClock } from "./yui-account-adapter";

const WEB = "https://askyui.test";
const TOKEN = "tok_SECRET_session_value";
const CODE = "eyJpZGVudGlmaWVyIjoiYWJjIiwic3RhdGUiOiJ4eXoifQ==";
const ANA = { email: "ana@example.com", name: "Ana Quispe" };
const PLAN = { kind: "cloud", status: "trial", trialEndsAt: "2026-11-01T00:00:00.000Z" };

/** A manual clock: `advance` runs every timer that came due. */
function fakeClock(): AccountClock & { advance(ms: number): void } {
  let now = 1_000_000;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => now,
    setTimeout: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout: (handle) => {
      timers.delete(handle as number);
    },
    advance(ms) {
      now += ms;
      for (const [id, timer] of timers) {
        if (timer.at <= now) {
          timers.delete(id);
          timer.fn();
        }
      }
    },
  };
}

function memorySessions(initial: StoredSession | null = null, persistent = true) {
  let value = initial;
  const saves: Array<StoredSession | null> = [];
  const store: SessionStore & { saves: typeof saves } = {
    persistent,
    saves,
    load: () => value,
    save: (next) => {
      value = next;
      saves.push(next);
    },
  };
  return store;
}

function exchangeOk(token = TOKEN): ExchangeResult {
  return { ok: true, token, user: ANA };
}

function fakeSignIn(overrides: Partial<BrowserSignIn> = {}) {
  const signIn = {
    begin: vi.fn(async () => {}),
    exchange: vi.fn(async (_code: string): Promise<ExchangeResult> => exchangeOk()),
    ...overrides,
  };
  return signIn satisfies BrowserSignIn;
}

type Route = () => Response | Promise<Response>;

/** A fake `fetch` keyed by "METHOD /path"; an unrouted request fails like an unreachable network. */
function fakeFetch(routes: Record<string, Route>) {
  const calls: Array<{ key: string; headers: Headers; body: string | null }> = [];
  const impl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const key = `${init?.method ?? "GET"} ${url.pathname}`;
    calls.push({
      key,
      headers: new Headers(init?.headers),
      body: typeof init?.body === "string" ? init.body : null,
    });
    const route = routes[key];
    if (!route) throw new TypeError("fetch failed");
    return await route();
  });
  return { fetch: impl as unknown as typeof fetch, calls };
}

const json =
  (body: unknown, status = 200): Route =>
  () =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const ONLINE: Record<string, Route> = {
  "GET /api/auth/get-session": json({ session: { token: TOKEN }, user: ANA }),
  "GET /api/v1/account": json({
    user: { id: "u1", ...ANA },
    plan: PLAN,
    seats: { used: 0, included: 2 },
  }),
  "POST /api/auth/sign-out": json({ success: true }),
};

let clock: ReturnType<typeof fakeClock>;
beforeEach(() => {
  clock = fakeClock();
});

interface Harness {
  adapter: YuiAccountAdapter;
  signIn: ReturnType<typeof fakeSignIn>;
  sessions: ReturnType<typeof memorySessions>;
  net: ReturnType<typeof fakeFetch>;
  opened: string[];
  snapshots: AccountSnapshot[];
}

function build(
  options: {
    routes?: Record<string, Route>;
    saved?: StoredSession | null;
    signIn?: ReturnType<typeof fakeSignIn>;
    sessions?: ReturnType<typeof memorySessions>;
    trialClaims?: TrialClaimPort;
  } = {},
): Harness {
  const signIn = options.signIn ?? fakeSignIn();
  const sessions = options.sessions ?? memorySessions(options.saved ?? null);
  const net = fakeFetch(options.routes ?? ONLINE);
  const opened: string[] = [];
  const adapter = new YuiAccountAdapter({
    webOrigin: WEB,
    signIn,
    sessions,
    fetch: net.fetch,
    openExternal: async (url) => {
      opened.push(url);
    },
    clock,
    ...(options.trialClaims ? { trialClaims: options.trialClaims } : {}),
  });
  const snapshots: AccountSnapshot[] = [];
  adapter.onChange((snapshot) => snapshots.push(snapshot));
  return { adapter, signIn, sessions, net, opened, snapshots };
}

const SAVED: StoredSession = {
  token: TOKEN,
  user: ANA,
  plan: { kind: "cloud", status: "trial", trialEndsAt: Date.parse(PLAN.trialEndsAt) },
  userId: "u1",
};

describe("starting", () => {
  it("is signed out when nothing was saved", () => {
    const { adapter } = build();
    expect(adapter.get()).toEqual({
      state: { status: "signed-out", lastFailure: null },
      canKeepSignIn: true,
    });
  });

  it("is signed in from the saved session, without touching the network", () => {
    const { adapter, net } = build({ saved: SAVED });
    expect(adapter.get().state).toMatchObject({ status: "signed-in", user: ANA });
    expect(net.calls).toEqual([]);
  });
});

describe("the browser step", () => {
  it("opens the browser through the plugin and waits 3 minutes", async () => {
    const { adapter, signIn, snapshots } = build();
    const snapshot = await adapter.startSignIn();

    expect(signIn.begin).toHaveBeenCalledTimes(1);
    expect(snapshot.state).toEqual({
      status: "waiting-browser",
      expiresAt: 1_000_000 + WAIT_BROWSER_MS,
    });
    expect(snapshots.at(-1)).toEqual(snapshot);
  });

  it("gives up after 3 minutes with a no-response failure", async () => {
    const { adapter } = build();
    await adapter.startSignIn();
    clock.advance(WAIT_BROWSER_MS - 1);
    expect(adapter.get().state.status).toBe("waiting-browser");
    clock.advance(1);
    expect(adapter.get().state).toEqual({ status: "signed-out", lastFailure: "no-response" });
  });

  it("opens the browser again and restarts the 3 minutes", async () => {
    const { adapter, signIn } = build();
    await adapter.startSignIn();
    clock.advance(WAIT_BROWSER_MS - 1000);
    await adapter.startSignIn();
    expect(signIn.begin).toHaveBeenCalledTimes(2);
    clock.advance(2000);
    expect(adapter.get().state.status).toBe("waiting-browser");
  });

  it("stays as it was, and reports it, when the browser cannot be opened", async () => {
    const signIn = fakeSignIn({
      begin: vi.fn(async () => {
        throw new Error("no browser");
      }),
    });
    const { adapter } = build({ signIn });
    await expect(adapter.startSignIn()).rejects.toThrow("no browser");
    expect(adapter.get().state).toEqual({ status: "signed-out", lastFailure: null });
  });

  it("cancels the wait without a failure message", async () => {
    const { adapter } = build();
    await adapter.startSignIn();
    expect(adapter.cancelSignIn().state).toEqual({ status: "signed-out", lastFailure: null });
    // The timer is gone: nothing fires later.
    clock.advance(WAIT_BROWSER_MS * 2);
    expect(adapter.get().state).toEqual({ status: "signed-out", lastFailure: null });
  });
});

describe("signing in with the deep link", () => {
  it("exchanges the code, stores the token, then reads the session and plan with Bearer", async () => {
    const { adapter, signIn, sessions, net } = build();
    await adapter.startSignIn();
    const snapshot = await adapter.handleCallback(CODE);

    expect(signIn.exchange).toHaveBeenCalledWith(CODE);
    expect(snapshot.state).toEqual({
      status: "signed-in",
      user: ANA,
      entitlements: {
        plan: { kind: "cloud", status: "trial", trialEndsAt: Date.parse(PLAN.trialEndsAt) },
        cloud: { status: "untracked" },
      },
    });
    expect(sessions.saves.at(-1)).toMatchObject({ token: TOKEN, user: ANA });

    expect(net.calls.map((c) => c.key)).toEqual([
      "GET /api/auth/get-session",
      "GET /api/v1/account",
    ]);
    for (const call of net.calls) {
      expect(call.headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
    }
  });

  it("never puts the token in a snapshot", async () => {
    const { adapter, snapshots } = build();
    await adapter.startSignIn();
    await adapter.handleCallback(CODE);
    expect(JSON.stringify([adapter.get(), ...snapshots])).not.toContain("SECRET");
  });

  it("clears the wait timer on success", async () => {
    const { adapter } = build();
    await adapter.startSignIn();
    await adapter.handleCallback(CODE);
    clock.advance(WAIT_BROWSER_MS * 2);
    expect(adapter.get().state.status).toBe("signed-in");
  });

  it("accepts a link that arrives after the wait ran out, if the plugin still has the verifier", async () => {
    const { adapter } = build();
    await adapter.startSignIn();
    clock.advance(WAIT_BROWSER_MS);
    expect(adapter.get().state.status).toBe("signed-out");
    await adapter.handleCallback(CODE);
    expect(adapter.get().state.status).toBe("signed-in");
  });

  it("stays signed in with an unknown plan when the account endpoint is unreachable", async () => {
    const { adapter } = build({
      routes: { ...ONLINE, "GET /api/v1/account": () => new Response("down", { status: 503 }) },
    });
    await adapter.handleCallback(CODE);
    expect(adapter.get().state).toMatchObject({
      status: "signed-in",
      entitlements: { plan: null, cloud: { status: "untracked" } },
    });
  });

  it("clears the previous account id before publishing the new signed-in session", async () => {
    const signIn = fakeSignIn({ exchange: vi.fn(async () => exchangeOk("tok_user_b")) });
    const routes: Record<string, Route> = { ...ONLINE };
    const { adapter } = build({ saved: SAVED, signIn, routes });
    await adapter.refresh();
    expect(adapter.syncBinding()?.userId).toBe("u1");
    routes["GET /api/auth/get-session"] = json({
      session: { token: "tok_user_b" },
      user: { email: "ben@example.com", name: "Ben" },
    });
    routes["GET /api/v1/account"] = json({
      user: { id: "u2", email: "ben@example.com", name: "Ben" },
      plan: PLAN,
      seats: { used: 1, included: 2 },
    });
    const bindingsOnNotify: Array<{ userId: string } | null> = [];
    adapter.onChange(() => bindingsOnNotify.push(adapter.syncBinding()));
    const snapshot = await adapter.useCode(CODE);
    expect(snapshot.state.status).toBe("signed-in");
    expect(bindingsOnNotify.every((binding) => binding === null || binding.userId === "u2")).toBe(
      true,
    );
    expect(adapter.syncBinding()?.userId).toBe("u2");
  });

  it("signing in over an existing session signs the old one out on the server", async () => {
    const NEW_TOKEN = "tok_NEW_session_value";
    const signIn = fakeSignIn({ exchange: vi.fn(async () => exchangeOk(NEW_TOKEN)) });
    const { adapter, net, sessions } = build({ saved: SAVED, signIn });
    await adapter.handleCallback(CODE);

    const out = net.calls.find((c) => c.key === "POST /api/auth/sign-out");
    expect(out?.headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
    expect(sessions.saves.some((save) => save?.token === NEW_TOKEN)).toBe(true);
    expect(
      net.calls
        .filter((c) => c.key === "GET /api/auth/get-session")
        .at(-1)
        ?.headers.get("authorization"),
    ).toBe(`Bearer ${NEW_TOKEN}`);
  });

  it("does not sign anything out when the same session comes back", async () => {
    const { adapter, net } = build({ saved: SAVED });
    await adapter.handleCallback(CODE);
    expect(net.calls.some((c) => c.key === "POST /api/auth/sign-out")).toBe(false);
  });

  // The browser page offers "Open Yui" 4 s after it redirected, whether or not the app already
  // opened, so the same code can arrive twice. The second exchange fails (the verifier is gone),
  // and that failure must not undo the sign-in the first one completed.
  it("stays signed in when the same code arrives again after signing in", async () => {
    const signIn = fakeSignIn({
      exchange: vi
        .fn<(code: string) => Promise<ExchangeResult>>()
        .mockResolvedValueOnce(exchangeOk())
        .mockResolvedValueOnce({ ok: false, kind: "not-started-here" }),
    });
    const { adapter, sessions, net, snapshots } = build({ signIn });
    await adapter.startSignIn();
    await adapter.handleCallback(CODE);
    const signedIn = adapter.get();
    expect(signedIn.state.status).toBe("signed-in");
    const broadcasts = snapshots.length;

    const snapshot = await adapter.handleCallback(CODE);

    expect(snapshot).toEqual(signedIn);
    expect(snapshots).toHaveLength(broadcasts);
    expect(sessions.saves.at(-1)).toMatchObject({ token: TOKEN, user: ANA });
    expect(net.calls.some((c) => c.key === "POST /api/auth/sign-out")).toBe(false);
  });

  it("shows no failure when the person signs out while a repeated code is being exchanged", async () => {
    let release: (value: ExchangeResult) => void = () => {};
    const signIn = fakeSignIn({
      exchange: vi.fn(
        () =>
          new Promise<ExchangeResult>((resolve) => {
            release = resolve;
          }),
      ),
    });
    const { adapter } = build({ saved: SAVED, signIn });

    const replay = adapter.handleCallback(CODE);
    await adapter.signOut();
    release({ ok: false, kind: "not-started-here" });
    await replay;

    expect(adapter.get().state).toEqual({ status: "signed-out", lastFailure: null });
  });

  it("stays signed in when a code that is not a code is pasted while signed in", async () => {
    const { adapter, signIn } = build({ saved: SAVED });
    const before = adapter.get();
    expect(await adapter.useCode("   ")).toEqual(before);
    expect(signIn.exchange).not.toHaveBeenCalled();
  });

  it("exchanges one code at a time", async () => {
    let release: (value: ExchangeResult) => void = () => {};
    const signIn = fakeSignIn({
      exchange: vi.fn(
        () =>
          new Promise<ExchangeResult>((resolve) => {
            release = resolve;
          }),
      ),
    });
    const { adapter } = build({ signIn });
    const first = adapter.handleCallback(CODE);
    await adapter.handleCallback(CODE);
    expect(signIn.exchange).toHaveBeenCalledTimes(1);
    release(exchangeOk());
    await first;
    expect(adapter.get().state.status).toBe("signed-in");
  });
});

describe("signing in with a pasted code", () => {
  it("passes the pasted value to the plugin unchanged, minus surrounding whitespace", async () => {
    const { adapter, signIn } = build();
    await adapter.startSignIn();
    await adapter.useCode(`  ${CODE}\n`);
    expect(signIn.exchange).toHaveBeenCalledWith(CODE);
    expect(adapter.get().state.status).toBe("signed-in");
  });

  it("takes the value out of a whole pasted link", async () => {
    const { adapter, signIn } = build();
    await adapter.useCode(`yui://auth/callback#token=${CODE}`);
    expect(signIn.exchange).toHaveBeenCalledWith(CODE);
  });

  it.each([
    ["invalid-code", "invalid-code"],
    ["not-started-here", "not-started-here"],
    ["offline", "offline"],
    ["unknown", "unknown"],
  ] as const)(
    "a failed exchange (%s) ends as that failure and saves nothing",
    async (kind, expected) => {
      const signIn = fakeSignIn({
        exchange: vi.fn(async (): Promise<ExchangeResult> => ({ ok: false, kind })),
      });
      const { adapter, sessions } = build({ signIn });
      await adapter.startSignIn();
      const snapshot = await adapter.useCode(CODE);
      expect(snapshot.state).toEqual({ status: "signed-out", lastFailure: expected });
      expect(sessions.saves).toEqual([]);
    },
  );

  it("rejects an empty or absurdly long paste without calling the plugin", async () => {
    const { adapter, signIn } = build();
    expect((await adapter.useCode("   ")).state).toEqual({
      status: "signed-out",
      lastFailure: "invalid-code",
    });
    expect((await adapter.useCode("x".repeat(5000))).state).toMatchObject({
      lastFailure: "invalid-code",
    });
    expect(signIn.exchange).not.toHaveBeenCalled();
  });

  it("can start again after a failure", async () => {
    const signIn = fakeSignIn({
      exchange: vi
        .fn<(code: string) => Promise<ExchangeResult>>()
        .mockResolvedValueOnce({ ok: false, kind: "not-started-here" })
        .mockResolvedValue(exchangeOk()),
    });
    const { adapter } = build({ signIn });
    await adapter.useCode(CODE);
    expect(adapter.get().state).toMatchObject({ lastFailure: "not-started-here" });
    await adapter.startSignIn();
    await adapter.useCode(CODE);
    expect(adapter.get().state.status).toBe("signed-in");
  });
});

describe("a build that does not know where to sign in", () => {
  function unconfigured() {
    const net = fakeFetch({});
    const opened: string[] = [];
    const adapter = new YuiAccountAdapter({
      webOrigin: null,
      signIn: null,
      sessions: memorySessions(),
      fetch: net.fetch,
      openExternal: async (url) => {
        opened.push(url);
      },
      clock,
    });
    return { adapter, net, opened };
  }

  it("reports not-configured instead of crashing, and opens nothing", async () => {
    const { adapter, net, opened } = unconfigured();
    const snapshot = await adapter.startSignIn();
    expect(snapshot.state).toEqual({ status: "signed-out", lastFailure: "not-configured" });
    adapter.openWeb("manage");
    await adapter.useCode(CODE);
    expect(opened).toEqual([]);
    expect(net.calls).toEqual([]);
  });
});

describe("refreshing", () => {
  it("keeps the server's user.id and trial in main and saves them, never in the snapshot", async () => {
    const trial = {
      included: 5 as const,
      claimIds: ["claim-1"],
      enforcement: "soft" as const,
    };
    const { adapter, sessions } = build({
      saved: SAVED,
      routes: {
        ...ONLINE,
        "GET /api/auth/get-session": json({ user: { id: "u1", ...ANA } }),
        "GET /api/v1/account": json({
          user: { id: "u1", ...ANA },
          plan: PLAN,
          seats: { used: 0, included: 2 },
          trial,
        }),
      },
    });
    await adapter.refresh();

    expect(adapter.trialAccount()).toEqual({ origin: WEB, accountId: "u1", trial });
    expect(sessions.saves.at(-1)).toMatchObject({ userId: "u1", trial });
    expect(JSON.stringify(adapter.get())).not.toContain("claim-1");
    expect(JSON.stringify(adapter.get())).not.toContain('"u1"');
  });

  it("keeps a stored session without user.id or trial signed in", () => {
    const legacy: StoredSession = { token: TOKEN, user: ANA, plan: null };
    const { adapter } = build({ saved: legacy });
    expect(adapter.get().state).toMatchObject({ status: "signed-in", user: ANA });
    expect(adapter.trialAccount()).toEqual({ origin: WEB, accountId: null, trial: null });
  });

  it("sends this account's unsent claims before reading the account, and marks a 200 sent", async () => {
    const trial = {
      included: 5 as const,
      claimIds: ["claim-1", "claim-2"],
      enforcement: "soft" as const,
    };
    const unsentClaims = vi.fn(() => ["claim-1", "claim-2"]);
    const markClaimsSent = vi.fn();
    const { adapter, net } = build({
      saved: SAVED,
      trialClaims: { unsentClaims, markClaimsSent },
      routes: {
        ...ONLINE,
        "GET /api/auth/get-session": json({ user: { id: "u1", ...ANA } }),
        "POST /api/v1/account/trial/claims": json(trial),
        "GET /api/v1/account": json({
          user: { id: "u1", ...ANA },
          plan: PLAN,
          seats: { used: 0, included: 2 },
          trial,
        }),
      },
    });
    await adapter.refresh();

    expect(unsentClaims).toHaveBeenCalledWith(WEB, "u1");
    expect(net.calls.map((call) => call.key)).toEqual([
      "GET /api/auth/get-session",
      "POST /api/v1/account/trial/claims",
      "POST /api/v1/account/trial/claims",
      "GET /api/v1/account",
    ]);
    expect(net.calls[1]!.body).toBe(JSON.stringify({ claimId: "claim-1" }));
    expect(net.calls[1]!.headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
    expect(net.calls[2]!.body).toBe(JSON.stringify({ claimId: "claim-2" }));
    expect(markClaimsSent.mock.calls).toEqual([
      [WEB, "u1", ["claim-1"]],
      [WEB, "u1", ["claim-2"]],
    ]);
    expect(adapter.trialAccount()?.trial).toEqual(trial);
  });

  it("leaves a claim for the next refresh when the claims endpoint does not answer 200", async () => {
    let claimStatus = 503;
    const trial = {
      included: 5 as const,
      claimIds: ["claim-1"],
      enforcement: "soft" as const,
    };
    const markClaimsSent = vi.fn();
    const { adapter, net } = build({
      saved: SAVED,
      trialClaims: {
        unsentClaims: () => ["claim-1"],
        markClaimsSent,
      },
      routes: {
        ...ONLINE,
        "GET /api/auth/get-session": json({ user: { id: "u1", ...ANA } }),
        "POST /api/v1/account/trial/claims": () =>
          claimStatus === 200 ? json(trial)() : new Response("down", { status: claimStatus }),
        "GET /api/v1/account": json({
          user: { id: "u1", ...ANA },
          plan: PLAN,
          seats: { used: 0, included: 2 },
          trial: { included: 5, claimIds: [], enforcement: "soft" },
        }),
      },
    });
    await adapter.refresh();
    expect(markClaimsSent).not.toHaveBeenCalled();

    claimStatus = 200;
    await adapter.refresh();
    expect(markClaimsSent).toHaveBeenCalledWith(WEB, "u1", ["claim-1"]);
    expect(
      net.calls.filter((call) => call.key === "POST /api/v1/account/trial/claims"),
    ).toHaveLength(2);
  });

  it("keeps the last good snapshot while offline", async () => {
    const { adapter } = build({ saved: SAVED, routes: {} });
    const before = adapter.get();
    await adapter.refresh();
    expect(adapter.get()).toEqual(before);
    expect(adapter.get().state.status).toBe("signed-in");
  });

  it("keeps the snapshot on a server error", async () => {
    const { adapter, sessions } = build({
      saved: SAVED,
      routes: { ...ONLINE, "GET /api/auth/get-session": () => new Response("x", { status: 502 }) },
    });
    await adapter.refresh();
    expect(adapter.get().state.status).toBe("signed-in");
    expect(sessions.saves).toEqual([]);
  });

  it("signs out when the server answers 401", async () => {
    const { adapter, sessions } = build({
      saved: SAVED,
      routes: { ...ONLINE, "GET /api/auth/get-session": json({ message: "no" }, 401) },
    });
    await adapter.refresh();
    expect(adapter.get().state).toEqual({ status: "signed-out", lastFailure: null });
    expect(sessions.saves.at(-1)).toBeNull();
  });

  it("signs out when the server no longer knows the session (200 with null)", async () => {
    const { adapter } = build({
      saved: SAVED,
      routes: { ...ONLINE, "GET /api/auth/get-session": json(null) },
    });
    await adapter.refresh();
    expect(adapter.get().state.status).toBe("signed-out");
  });

  it("signs out when the account endpoint answers 401", async () => {
    const { adapter } = build({
      saved: SAVED,
      routes: { ...ONLINE, "GET /api/v1/account": json({ code: "UNAUTHORIZED" }, 401) },
    });
    await adapter.refresh();
    expect(adapter.get().state.status).toBe("signed-out");
  });

  it("picks up a changed plan and a changed name, and saves them for the next launch", async () => {
    const renamed = { email: ANA.email, name: "Ana Q." };
    const { adapter, sessions, snapshots } = build({
      saved: SAVED,
      routes: {
        ...ONLINE,
        "GET /api/auth/get-session": json({ user: renamed }),
        "GET /api/v1/account": json({
          user: { id: "u1", ...renamed },
          plan: { kind: "cloud", status: "active", trialEndsAt: null },
          seats: { used: 1, included: 2 },
        }),
      },
    });
    await adapter.refresh();
    expect(adapter.get().state).toMatchObject({
      user: renamed,
      entitlements: { plan: { kind: "cloud", status: "active", trialEndsAt: null } },
    });
    expect(sessions.saves.at(-1)).toMatchObject({ user: renamed });
    expect(snapshots).toHaveLength(1);
  });

  it("does not broadcast or rewrite anything when nothing changed", async () => {
    const { adapter, sessions, snapshots } = build({ saved: SAVED });
    await adapter.refresh();
    expect(snapshots).toEqual([]);
    expect(sessions.saves).toEqual([]);
  });

  it("notifies listeners when only the resolved user id changes", async () => {
    const { userId: _unknown, ...savedWithoutId } = SAVED;
    const { adapter, snapshots } = build({ saved: savedWithoutId });
    expect(adapter.syncBinding()).toBeNull();
    await adapter.refresh();
    expect(snapshots).toHaveLength(1);
    expect(adapter.syncBinding()).toMatchObject({ userId: "u1" });
  });

  it("is a no-op when signed out", async () => {
    const { adapter, net } = build();
    await adapter.refresh();
    expect(net.calls).toEqual([]);
  });

  it("is throttled by minIntervalMs, and runs again once it has passed", async () => {
    const { adapter, net } = build({ saved: SAVED });
    await adapter.refresh({ minIntervalMs: 60_000 });
    expect(net.calls).toHaveLength(2);
    clock.advance(59_000);
    await adapter.refresh({ minIntervalMs: 60_000 });
    expect(net.calls).toHaveLength(2);
    clock.advance(1_000);
    await adapter.refresh({ minIntervalMs: 60_000 });
    expect(net.calls).toHaveLength(4);
  });

  it("shares one read between overlapping refreshes", async () => {
    const { adapter, net } = build({ saved: SAVED });
    await Promise.all([adapter.refresh(), adapter.refresh()]);
    expect(net.calls).toHaveLength(2);
  });

  it("does not resurrect a session that was signed out while the read was in flight", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { adapter } = build({
      saved: SAVED,
      routes: {
        ...ONLINE,
        "GET /api/v1/account": async () => {
          await gate;
          return json({
            user: { id: "u1", ...ANA },
            plan: { kind: "cloud", status: "active", trialEndsAt: null },
            seats: { used: 0, included: 2 },
          })();
        },
      },
    });
    const reading = adapter.refresh();
    await Promise.resolve();
    await vi.waitFor(() => expect(adapter.get().state.status).toBe("signed-in"));
    const out = adapter.signOut();
    release();
    await Promise.all([reading, out]);
    expect(adapter.get().state.status).toBe("signed-out");
  });
});

describe("signing out", () => {
  it("ends this Mac's session on the server with Bearer, then forgets it", async () => {
    const { adapter, sessions, net } = build({ saved: SAVED });
    const snapshot = await adapter.signOut();

    const call = net.calls.find((c) => c.key === "POST /api/auth/sign-out");
    expect(call?.headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
    expect(call?.body).toBe("{}");
    expect(snapshot.state).toEqual({ status: "signed-out", lastFailure: null });
    expect(sessions.saves.at(-1)).toBeNull();
  });

  it("still signs out on this Mac when the server cannot be reached", async () => {
    const { adapter, sessions } = build({ saved: SAVED, routes: {} });
    await adapter.signOut();
    expect(adapter.get().state.status).toBe("signed-out");
    expect(sessions.saves.at(-1)).toBeNull();
  });

  it("does not use the old token after signing out", async () => {
    const { adapter, net } = build({ saved: SAVED });
    await adapter.signOut();
    const before = net.calls.length;
    await adapter.refresh();
    expect(net.calls).toHaveLength(before);
  });
});

describe("opening askyui.app", () => {
  it("opens the plan page for upgrade-cloud and the billing page for manage, on the web origin", async () => {
    const { adapter, opened } = build({ saved: SAVED });
    adapter.openWeb("upgrade-cloud");
    adapter.openWeb("manage");
    await Promise.resolve();
    expect(opened).toEqual([`${WEB}/dashboard/plan`, `${WEB}/dashboard/billing`]);
  });
});

describe("when this Mac cannot encrypt", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "yui-account-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const unavailable: SafeStorageLike = {
    isEncryptionAvailable: () => false,
    encryptString: () => {
      throw new Error("must not be called");
    },
    decryptString: () => {
      throw new Error("must not be called");
    },
  };

  it("signs in for this run, says it cannot keep the sign-in, and writes nothing", async () => {
    const sessions = new KeychainSessionStore(join(dir, "account.enc"), unavailable, WEB);
    const net = fakeFetch(ONLINE);
    const adapter = new YuiAccountAdapter({
      webOrigin: WEB,
      signIn: fakeSignIn(),
      sessions,
      fetch: net.fetch,
      openExternal: async () => {},
      clock,
    });

    await adapter.handleCallback(CODE);

    expect(adapter.get().state.status).toBe("signed-in");
    expect(adapter.get().canKeepSignIn).toBe(false);
    expect(readdirSync(dir)).toEqual([]);

    // The next launch starts signed out.
    const relaunched = new YuiAccountAdapter({
      webOrigin: WEB,
      signIn: fakeSignIn(),
      sessions: new KeychainSessionStore(join(dir, "account.enc"), unavailable, WEB),
      fetch: net.fetch,
      openExternal: async () => {},
      clock,
    });
    expect(relaunched.get().state.status).toBe("signed-out");
  });
});
