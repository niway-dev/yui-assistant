import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserSignIn, ExchangeResult } from "../account/browser-sign-in";
import type { SessionStore, StoredSession } from "../account/session-store";
import { YuiAccountAdapter } from "../account/yui-account-adapter";
import { FreeSessionsService } from "./free-sessions-service";
import { FREE_SESSIONS_FILENAME, FreeSessionsLedgerStore } from "./ledger-store";

const WEB = "https://askyui.test";
const NOW = 5_000_000;
const SESSION_AT = NOW + 1_000;

interface ServerUser {
  id: string;
  email: string;
  name: string | null;
  token: string;
  claims: string[];
  enforcement: "soft" | "hard";
  plan: {
    kind: "license" | "cloud";
    status: "trial" | "active" | "canceled";
    trialEndsAt: string | null;
  } | null;
}

function makeUser(overrides: Partial<ServerUser> = {}): ServerUser {
  return {
    id: "u-ana",
    email: "ana@example.com",
    name: "Ana Quispe",
    token: "tok_ana",
    claims: [],
    enforcement: "soft",
    plan: { kind: "cloud", status: "trial", trialEndsAt: "2027-01-01T00:00:00.000Z" },
    ...overrides,
  };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

function makeServer(initialUsers: ServerUser[] = []) {
  const byToken = new Map(initialUsers.map((user) => [user.token, user]));
  let offline = false;
  const dropClaimReplyFor = new Set<string>();
  const claimPosts: Array<{ token: string; claimId: string }> = [];
  const trialView = (user: ServerUser) => ({
    included: 5 as const,
    claimIds: [...user.claims],
    enforcement: user.enforcement,
  });
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (offline) throw new TypeError("fetch failed");
    const url = new URL(String(input));
    const token = new Headers(init?.headers).get("authorization")?.replace(/^Bearer /, "") ?? "";
    const user = byToken.get(token);
    const method = init?.method ?? "GET";
    const key = `${method} ${url.pathname}`;
    if (key === "GET /api/auth/get-session") {
      if (!user) return json({ message: "no" }, 401);
      return json({
        session: { token },
        user: { id: user.id, email: user.email, name: user.name },
      });
    }
    if (key === "POST /api/auth/sign-out") return json({ success: true });
    if (key === "GET /api/v1/account") {
      if (!user) return json({ message: "no" }, 401);
      return json({
        user: { id: user.id, email: user.email, name: user.name },
        plan: user.plan,
        seats: { used: 0, included: 2 },
        trial: trialView(user),
      });
    }
    if (key === "POST /api/v1/account/trial/claims") {
      if (!user) return json({ message: "no" }, 401);
      const { claimId } = JSON.parse(String(init?.body ?? "{}")) as { claimId: string };
      claimPosts.push({ token, claimId });
      if (!user.claims.includes(claimId) && user.claims.length < 5) user.claims.push(claimId);
      if (dropClaimReplyFor.delete(claimId)) throw new TypeError("fetch failed");
      return json(trialView(user));
    }
    return new Response("not found", { status: 404 });
  });
  return {
    byToken,
    fetch: fetch as unknown as typeof fetch,
    claimPosts,
    dropClaimReplyFor,
    addUser(user: ServerUser) {
      byToken.set(user.token, user);
      return user;
    },
    setOffline(value: boolean) {
      offline = value;
    },
  };
}

function memorySessions(initial: StoredSession | null = null) {
  let value = initial;
  const store: SessionStore = {
    persistent: true,
    load: () => value,
    save: (next) => {
      value = next;
    },
  };
  return store;
}

function savedSession(user: ServerUser, extra: Partial<StoredSession> = {}): StoredSession {
  return {
    token: user.token,
    user: { email: user.email, name: user.name },
    plan: null,
    ...extra,
  };
}

let dirs: string[] = [];

beforeEach(() => {
  dirs = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function build(
  options: {
    users?: ServerUser[];
    saved?: StoredSession | null;
  } = {},
) {
  const dir = mkdtempSync(join(tmpdir(), "yui-free-sessions-int-"));
  dirs.push(dir);
  const server = makeServer(options.users ?? []);
  let nextExchange: ExchangeResult = { ok: false, kind: "unknown" };
  const signIn: BrowserSignIn = {
    begin: vi.fn(async () => {}),
    exchange: vi.fn(async () => nextExchange),
  };
  const ledger = new FreeSessionsLedgerStore(dir, () => NOW);
  const sessions = memorySessions(options.saved ?? null);
  let backing: FreeSessionsService | undefined;
  const adapter = new YuiAccountAdapter({
    webOrigin: WEB,
    signIn,
    sessions,
    fetch: server.fetch,
    openExternal: async () => {},
    trialClaims: {
      unsentClaims: (origin, accountId) => backing?.unsentClaims(origin, accountId) ?? [],
      markClaimsSent: (origin, accountId, claimIds) =>
        backing?.markClaimsSent(origin, accountId, claimIds),
    },
  });
  const claimIds = Array.from({ length: 40 }, (_, i) => `claim-${i + 1}`);
  let nextClaim = 0;
  const service = new FreeSessionsService({
    ledger,
    account: adapter,
    canSignIn: true,
    newClaimId: () => claimIds[nextClaim++] ?? `claim-${nextClaim}`,
  });
  backing = service;

  async function signInAs(user: ServerUser): Promise<void> {
    nextExchange = {
      ok: true,
      token: user.token,
      user: { id: user.id, email: user.email, name: user.name },
    };
    await adapter.useCode("code");
  }

  function checkAndCharge(sessionId: string, startedAt = SESSION_AT) {
    const check = service.check({ sessionId, startedAt });
    if (check.ok) check.charge();
    return check;
  }

  return {
    dir,
    server,
    ledger,
    sessions,
    adapter,
    service,
    signInAs,
    checkAndCharge,
    savedFile: () => join(dir, FREE_SESSIONS_FILENAME),
    readLedger: () =>
      JSON.parse(readFileSync(join(dir, FREE_SESSIONS_FILENAME), "utf8")) as {
        introducedAt: number;
        entries: Array<Record<string, unknown>>;
      },
  };
}

describe("free sessions — desktop main with the real account adapter", () => {
  it("answers 1–3 locally, refuses 4 signed out, gives 5 more signed in, then shows the soft notice and still answers", async () => {
    const h = build();
    for (const id of ["s1", "s2", "s3"]) {
      expect(h.checkAndCharge(id)).toMatchObject({ ok: true });
    }
    expect(h.checkAndCharge("s4")).toEqual({ ok: false, code: "sign-in-required" });
    expect(h.service.getView()).toMatchObject({
      local: { used: 3, included: 3 },
      account: null,
      next: "sign-in-required",
    });

    const ana = h.server.addUser(makeUser());
    await h.signInAs(ana);
    expect(h.service.getView()).toEqual({
      local: { used: 3, included: 3 },
      account: { used: 0, included: 5 },
      enforcement: "soft",
      next: "open",
      canSignIn: true,
    });

    for (let i = 4; i <= 8; i++) {
      expect(h.checkAndCharge(`s${i}`)).toMatchObject({ ok: true });
      await h.adapter.refresh();
    }
    expect(h.readLedger().entries).toHaveLength(8);
    expect(ana.claims).toHaveLength(5);
    expect(
      h
        .readLedger()
        .entries.slice(3)
        .every((entry) => entry.sent === true),
    ).toBe(true);
    expect(h.service.getView()).toEqual({
      local: { used: 3, included: 3 },
      account: { used: 5, included: 5 },
      enforcement: "soft",
      next: "soft-exhausted",
      canSignIn: true,
    });

    // Soft: the 9th still answers, charges nothing, and the notice state stays.
    expect(h.checkAndCharge("s9")).toMatchObject({ ok: true });
    expect(h.readLedger().entries).toHaveLength(8);
    expect(h.service.getView().next).toBe("soft-exhausted");
  });

  it("signing in after 1 of 3 local sessions still gives 8 in total", async () => {
    const h = build();
    expect(h.checkAndCharge("s1")).toMatchObject({ ok: true });
    const ana = h.server.addUser(makeUser());
    await h.signInAs(ana);

    for (const id of ["s2", "s3", "s4", "s5", "s6", "s7", "s8"]) {
      expect(h.checkAndCharge(id)).toMatchObject({ ok: true });
      await h.adapter.refresh();
    }
    const entries = h.readLedger().entries;
    expect(entries).toHaveLength(8);
    expect(entries.filter((entry) => entry.to === "local")).toHaveLength(3);
    expect(entries.filter((entry) => entry.to === "account")).toHaveLength(5);
    expect(h.service.getView().next).toBe("soft-exhausted");
    expect(h.checkAndCharge("s9")).toMatchObject({ ok: true });
  });

  it("refuses trial-exhausted when the server says hard, even with an active plan", async () => {
    const ana = makeUser({
      claims: ["c1", "c2", "c3", "c4", "c5"],
      enforcement: "hard",
      plan: { kind: "license", status: "active", trialEndsAt: null },
    });
    const h = build({ users: [ana], saved: savedSession(ana) });
    for (const id of ["s1", "s2", "s3"]) h.checkAndCharge(id);
    await h.adapter.refresh();
    expect(h.service.getView()).toMatchObject({
      enforcement: "hard",
      next: "trial-exhausted",
    });
    expect(h.checkAndCharge("s4")).toEqual({ ok: false, code: "trial-exhausted" });
  });

  it("sign-out, a 401 and an account switch during an answer still charge the original target", async () => {
    const ana = makeUser();
    const bob = makeUser({
      id: "u-bob",
      email: "bob@example.com",
      name: "Bob",
      token: "tok_bob",
    });
    const h = build({
      users: [ana, bob],
      saved: savedSession(ana, { userId: ana.id, trial: trialOf(ana) }),
    });
    for (const id of ["s1", "s2", "s3"]) h.checkAndCharge(id);

    // Sign-out during the answer.
    const signOutCheck = h.service.check({ sessionId: "s4", startedAt: SESSION_AT });
    expect(signOutCheck.ok).toBe(true);
    await h.adapter.signOut();
    if (signOutCheck.ok) signOutCheck.charge();
    expect(h.readLedger().entries.at(-1)).toMatchObject({
      sessionId: "s4",
      to: "account",
      accountId: ana.id,
      claimId: "claim-1",
      sent: false,
    });

    // A 401 during the answer.
    await h.signInAs(ana);
    const rejectedCheck = h.service.check({ sessionId: "s5", startedAt: SESSION_AT });
    expect(rejectedCheck.ok).toBe(true);
    h.server.byToken.delete(ana.token);
    await h.adapter.refresh();
    expect(h.adapter.get().state.status).toBe("signed-out");
    if (rejectedCheck.ok) rejectedCheck.charge();
    expect(h.readLedger().entries.at(-1)).toMatchObject({
      sessionId: "s5",
      accountId: ana.id,
      claimId: "claim-2",
    });

    // Switching account during the answer.
    h.server.byToken.set(ana.token, ana);
    await h.signInAs(ana);
    const switchCheck = h.service.check({ sessionId: "s6", startedAt: SESSION_AT });
    expect(switchCheck.ok).toBe(true);
    await h.signInAs(bob);
    if (switchCheck.ok) switchCheck.charge();
    expect(h.readLedger().entries.at(-1)).toMatchObject({
      sessionId: "s6",
      accountId: ana.id,
      claimId: "claim-3",
    });
  });

  it("a reply lost after the server saved the claim is counted once after the next refresh", async () => {
    const h = build();
    for (const id of ["s1", "s2", "s3"]) h.checkAndCharge(id);
    const ana = h.server.addUser(makeUser());
    await h.signInAs(ana);

    h.server.dropClaimReplyFor.add("claim-1");
    expect(h.checkAndCharge("s4")).toMatchObject({ ok: true });
    await h.adapter.refresh();

    expect(ana.claims).toEqual(["claim-1"]);
    expect(h.readLedger().entries.at(-1)).toMatchObject({
      sessionId: "s4",
      claimId: "claim-1",
      sent: false,
    });
    expect(h.service.getView().account).toEqual({ used: 1, included: 5 });

    await h.adapter.refresh();
    expect(h.readLedger().entries.at(-1)).toMatchObject({
      sessionId: "s4",
      claimId: "claim-1",
      sent: true,
    });
    expect(h.service.getView().account).toEqual({ used: 1, included: 5 });
    expect(h.server.claimPosts.filter((post) => post.claimId === "claim-1")).toHaveLength(2);
  });

  it("offline: allows and queues the claim, sends it later, and only for its own account", async () => {
    const ana = makeUser();
    const bob = makeUser({
      id: "u-bob",
      email: "bob@example.com",
      name: "Bob",
      token: "tok_bob",
    });
    const h = build({
      users: [ana, bob],
      saved: savedSession(ana, { userId: ana.id, trial: trialOf(ana) }),
    });
    for (const id of ["s1", "s2", "s3"]) h.checkAndCharge(id);
    h.server.setOffline(true);
    expect(h.checkAndCharge("s4")).toMatchObject({ ok: true });
    await h.adapter.refresh();
    expect(h.readLedger().entries.at(-1)).toMatchObject({
      sessionId: "s4",
      origin: WEB,
      accountId: ana.id,
      claimId: "claim-1",
      sent: false,
    });
    expect(h.service.getView()).toMatchObject({
      account: { used: 1, included: 5 },
      next: "open",
    });

    // Offline sign-in as Bob: the queued Ana claim must not go with him.
    h.server.setOffline(false);
    await h.signInAs(bob);
    await h.adapter.refresh();
    expect(h.server.claimPosts).toEqual([]);
    expect(h.service.getView().account).toEqual({ used: 0, included: 5 });

    // Back to Ana: her queued claim is sent once, then marked sent.
    await h.signInAs(ana);
    expect(h.server.claimPosts).toEqual([{ token: ana.token, claimId: "claim-1" }]);
    expect(h.readLedger().entries.at(-1)).toMatchObject({
      sessionId: "s4",
      claimId: "claim-1",
      sent: true,
    });
    expect(h.service.getView().account).toEqual({ used: 1, included: 5 });
  });

  it("a second account starts at 0 even after the first used all 5", async () => {
    const ana = makeUser({ claims: ["c1", "c2", "c3", "c4", "c5"] });
    const bob = makeUser({
      id: "u-bob",
      email: "bob@example.com",
      name: "Bob",
      token: "tok_bob",
    });
    const h = build({
      users: [ana, bob],
      saved: savedSession(bob, { userId: bob.id, trial: trialOf(bob) }),
    });
    for (const id of ["s1", "s2", "s3"]) h.checkAndCharge(id);
    await h.adapter.refresh();
    expect(h.service.getView().account).toEqual({ used: 0, included: 5 });
    expect(h.checkAndCharge("s4")).toMatchObject({ ok: true });
    expect(h.readLedger().entries.at(-1)).toMatchObject({
      accountId: bob.id,
      claimId: "claim-1",
    });
  });

  it("keeps a session stored before this version signed in, and drops the optional trial when unread", async () => {
    const ana = makeUser();
    const legacy = savedSession(ana);
    const h = build({ users: [ana], saved: legacy });
    expect(h.adapter.get().state).toMatchObject({ status: "signed-in" });
    expect(h.adapter.trialAccount()).toEqual({
      origin: WEB,
      accountId: null,
      trial: null,
    });
    for (const id of ["s1", "s2", "s3"]) h.checkAndCharge(id);
    // Id and trial unread: policy allows without charging (rule 7).
    expect(h.checkAndCharge("s4")).toMatchObject({ ok: true });
    expect(h.readLedger().entries).toHaveLength(3);
    expect(h.adapter.get().state).toMatchObject({ status: "signed-in" });

    await h.adapter.refresh();
    expect(h.adapter.trialAccount()).toEqual({
      origin: WEB,
      accountId: ana.id,
      trial: { included: 5, claimIds: [], enforcement: "soft" },
    });
    expect(h.checkAndCharge("s4")).toMatchObject({ ok: true });
    expect(h.readLedger().entries.at(-1)).toMatchObject({
      accountId: ana.id,
      claimId: "claim-1",
      sent: false,
    });
  });
});

function trialOf(user: ServerUser) {
  return {
    included: 5 as const,
    claimIds: [...user.claims],
    enforcement: user.enforcement,
  };
}
