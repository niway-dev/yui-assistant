import {
  parseAccountTrial,
  type AccountTrial,
} from "@invisible-assistant/overlay-core/free-sessions";
import type {
  AccountEntitlements,
  AccountPlan,
  AccountSignInFailure,
  AccountSnapshot,
  AccountState,
  AccountUser,
  AccountWebTarget,
} from "@shared/types";
import { log } from "../observability/log";
import {
  WEB_TARGET_PATHS,
  type AccountService,
  type AccountTrialIdentity,
  type TrialClaimPort,
} from "./account-service";
import type { BrowserSignIn } from "./browser-sign-in";
import type { SessionStore, StoredSession } from "./session-store";

/** How long the browser has to come back before the wait gives up. */
export const WAIT_BROWSER_MS = 3 * 60 * 1000;
/** One request to askyui.app gives up after this long. */
const REQUEST_TIMEOUT_MS = 15_000;
/** The longest pasted value taken seriously; a real code is a few hundred characters. */
const MAX_CODE_LENGTH = 4096;

/** Time, injected so the 3-minute wait is testable without waiting. */
export interface AccountClock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const SYSTEM_CLOCK: AccountClock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export interface YuiAccountOptions {
  /**
   * `https://askyui.app` (or the local web app): serves the sign-in page and proxies `/api/*`.
   * `null` when this build was made without one (`MAIN_VITE_WEB_URL`): sign-in then reports
   * `not-configured` instead of crashing.
   */
  webOrigin: string | null;
  /** The browser sign-in: PKCE, state, opening the browser, and the code exchange. `null` with no web origin. */
  signIn: BrowserSignIn | null;
  sessions: SessionStore;
  fetch?: typeof fetch;
  /** Opens a URL in the default browser. */
  openExternal: (url: string) => Promise<void>;
  clock?: AccountClock;
  /** The free-sessions ledger's claim queue (ADR-0095). Absent in tests that do not exercise claims. */
  trialClaims?: TrialClaimPort;
}

/** The three ways a call to askyui.app can end, besides success. */
export type AccountApiReply =
  | { kind: "ok"; json: unknown }
  /** 401: the server no longer accepts this session. */
  | { kind: "rejected" }
  /** Unreachable, timed out, or a 5xx: says nothing about the session itself. */
  | { kind: "unavailable" };

/**
 * The real Yui account (ADR-0059): sign-in in the browser, the code exchange
 * through `@better-auth/electron`, the session sent as `Authorization: Bearer`
 * to the web origin's `/api/*` proxy.
 *
 * States: `signed-out` -> `waiting-browser` (3 minutes) -> `signed-in`. The
 * deep link and the pasted code take the same path (`complete`); the PKCE
 * verifier the plugin created when the browser was opened is the real gate, so
 * a code is accepted whenever it arrives, not only while the wait is showing.
 *
 * The token is private to this class and to the `SessionStore` (Keychain via
 * `safeStorage`); snapshots never contain it. The server's `user.id` and
 * `trial` are also main-process only (ADR-0095), kept for the free-sessions
 * policy and never added to `AccountUser`. Being offline never signs anyone
 * out: only a 401 or an empty session from the server does.
 */
export class YuiAccountAdapter implements AccountService {
  private state: AccountState;
  private token: string | null;
  /** Main-process only; `null` until the server read it. */
  private accountId: string | null;
  /** Main-process only; `null` until `GET /api/v1/account` returned it. */
  private trial: AccountTrial | null;
  private timer: unknown = null;
  private exchanging = false;
  private refreshing: Promise<void> | null = null;
  private lastRefreshAt = Number.NEGATIVE_INFINITY;
  private readonly listeners = new Set<(snapshot: AccountSnapshot) => void>();
  private readonly trialListeners = new Set<() => void>();
  private readonly clock: AccountClock;
  private readonly fetchFn: typeof fetch;

  constructor(private readonly options: YuiAccountOptions) {
    this.clock = options.clock ?? SYSTEM_CLOCK;
    this.fetchFn = options.fetch ?? fetch;
    const saved = options.sessions.load();
    this.token = saved?.token ?? null;
    this.accountId = saved?.userId ?? null;
    this.trial = saved?.trial ?? null;
    this.state = saved
      ? { status: "signed-in", user: saved.user, entitlements: entitlementsOf(saved.plan) }
      : { status: "signed-out", lastFailure: null };
  }

  get(): AccountSnapshot {
    return { state: this.state, canKeepSignIn: this.options.sessions.persistent };
  }

  trialAccount(): AccountTrialIdentity | null {
    if (
      this.token === null ||
      this.state.status !== "signed-in" ||
      this.options.webOrigin === null
    ) {
      return null;
    }
    return { origin: this.options.webOrigin, accountId: this.accountId, trial: this.trial };
  }

  onTrialChange(listener: () => void): () => void {
    this.trialListeners.add(listener);
    return () => {
      this.trialListeners.delete(listener);
    };
  }

  async startSignIn(): Promise<AccountSnapshot> {
    if (this.state.status === "signed-in") return this.get();
    if (this.options.signIn === null) {
      this.fail("not-configured");
      return this.get();
    }
    // Throws if the browser cannot be opened: the state stays as it was and the caller reports it.
    await this.options.signIn.begin();
    log("info", "account.sign-in.start");
    this.set(
      { status: "waiting-browser", expiresAt: this.clock.now() + WAIT_BROWSER_MS },
      () => this.fail("no-response"),
      WAIT_BROWSER_MS,
    );
    return this.get();
  }

  useCode(value: string): Promise<AccountSnapshot> {
    return this.complete(normalizePasted(value), "paste");
  }

  handleCallback(value: string): Promise<AccountSnapshot> {
    return this.complete(value, "link");
  }

  cancelSignIn(): AccountSnapshot {
    if (this.state.status === "waiting-browser") {
      this.set({ status: "signed-out", lastFailure: null });
    }
    return this.get();
  }

  async signOut(): Promise<AccountSnapshot> {
    const token = this.token;
    if (token !== null) {
      // Best effort: this Mac signs out whatever the server answers, but the
      // server's copy of the session is only ended when it was reachable.
      const reply = await this.request("POST", "/api/auth/sign-out", token, "{}");
      if (reply.kind !== "ok") log("warn", "account.sign-out.remote-failed", { reply: reply.kind });
    }
    log("info", "account.sign-out");
    this.forgetSession();
    this.set({ status: "signed-out", lastFailure: null });
    return this.get();
  }

  refresh(options: { minIntervalMs?: number } = {}): Promise<void> {
    if (this.token === null || this.state.status !== "signed-in") return Promise.resolve();
    if (this.clock.now() - this.lastRefreshAt < (options.minIntervalMs ?? 0)) {
      return Promise.resolve();
    }
    this.refreshing ??= this.readServer().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  openWeb(target: AccountWebTarget): void {
    if (this.options.webOrigin === null) {
      log("warn", "account.open-web.not-configured", { target });
      return;
    }
    const url = `${this.options.webOrigin}${WEB_TARGET_PATHS[target]}`;
    this.options.openExternal(url).catch((error: unknown) => {
      log("warn", "account.open-web.failed", { target, error: String(error) });
    });
  }

  onChange(listener: (snapshot: AccountSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Exchanges a code (from the deep link or pasted) for this Mac's own session. */
  private async complete(value: string, source: "link" | "paste"): Promise<AccountSnapshot> {
    // Read when the code arrives, not after the exchange: a code that fails never ends a session
    // this Mac already had (the same code arriving twice, from the done page's "Open Yui" after the
    // app already opened), nor reports a failure over a sign-out made while it was exchanging.
    const signedInOnArrival = this.state.status === "signed-in";
    const reject = (kind: AccountSignInFailure): AccountSnapshot => {
      log("info", "account.sign-in.failed", { source, kind });
      if (!signedInOnArrival) this.fail(kind);
      return this.get();
    };
    const signIn = this.options.signIn;
    if (signIn === null) return reject("not-configured");
    if (this.exchanging) return this.get();
    if (value.length === 0 || value.length > MAX_CODE_LENGTH) return reject("invalid-code");
    this.exchanging = true;
    const previousToken = this.token;
    try {
      const result = await signIn.exchange(value);
      if (!result.ok) return reject(result.kind);
      const user: AccountUser = { email: result.user.email, name: result.user.name };
      this.token = result.token;
      // A new sign-in starts with a new identity: the old account's id and trial must not carry over.
      this.accountId = result.user.id ?? null;
      this.trial = null;
      this.options.sessions.save(this.storedSession(result.token, user, null));
      this.lastRefreshAt = Number.NEGATIVE_INFINITY;
      log("info", "account.sign-in.done", { source });
      this.set({ status: "signed-in", user, entitlements: entitlementsOf(null) });
      this.notifyTrialChange();
    } finally {
      this.exchanging = false;
    }
    // Signing in over an existing session ends the old one on the server, so it does not linger.
    if (previousToken !== null && previousToken !== this.token) {
      void this.request("POST", "/api/auth/sign-out", previousToken, "{}");
    }
    // The plan comes from the account endpoint; a failure here leaves the plan unknown, not the sign-in undone.
    await this.refresh();
    return this.get();
  }

  /** Reads the session and the plan. Offline or a 5xx keeps the last good snapshot. */
  private async readServer(): Promise<void> {
    const token = this.token;
    if (token === null || this.state.status !== "signed-in") return;
    this.lastRefreshAt = this.clock.now();

    const session = await this.request("GET", "/api/auth/get-session", token);
    if (session.kind === "unavailable") {
      log("info", "account.refresh.unavailable");
      return;
    }
    // Better Auth answers 200 with `null` for a session it no longer knows.
    if (session.kind === "rejected" || (session.kind === "ok" && session.json === null)) {
      this.endRejectedSession(token);
      return;
    }
    const sessionUser = session.kind === "ok" ? userOf(session.json) : null;
    if (sessionUser === null) {
      log("warn", "account.refresh.unexpected-session-shape");
      return;
    }

    // Send this account's queued claims before reading the account, so the
    // trial we read below already includes them (ADR-0095).
    const claimAccountId = sessionUser.id ?? this.accountId;
    if (claimAccountId !== null) {
      await this.sendClaims(token, claimAccountId);
      if (this.token !== token || this.state.status !== "signed-in") return;
    }

    const account = await this.request("GET", "/api/v1/account", token);
    if (account.kind === "rejected") {
      this.endRejectedSession(token);
      return;
    }
    if (this.token !== token || this.state.status !== "signed-in") return;
    const accountOk = account.kind === "ok";
    const previousPlan = this.state.entitlements.plan;
    const plan = accountOk ? planOf(account.json) : previousPlan;
    const accountId =
      (accountOk ? userIdOf(account.json) : null) ?? sessionUser.id ?? this.accountId;
    const trial = accountOk ? (trialOf(account.json) ?? this.trial) : this.trial;

    const accountIdChanged = accountId !== this.accountId;
    const identityChanged =
      accountIdChanged || JSON.stringify(trial) !== JSON.stringify(this.trial);
    this.accountId = accountId;
    this.trial = trial;

    const next: AccountState = {
      status: "signed-in",
      user: sessionUser.user,
      entitlements: entitlementsOf(plan),
    };
    const snapshotChanged = JSON.stringify(next) !== JSON.stringify(this.state);
    // A new account id alone is published too: Cloud Sync binds to it.
    if (snapshotChanged || accountIdChanged) {
      this.set(next);
    }
    if (identityChanged) this.notifyTrialChange();
    if (snapshotChanged || identityChanged) {
      this.options.sessions.save(this.storedSession(token, sessionUser.user, plan));
    }
  }

  /**
   * Sends each unsent claim once. A 200 marks that claim sent (and its body
   * is an `AccountTrial`, applied right away so a later failed account read
   * cannot undercount it); any other answer leaves it queued for the next
   * refresh. Only claims of this origin and this signed-in account are sent.
   */
  private async sendClaims(token: string, accountId: string): Promise<void> {
    const port = this.options.trialClaims;
    const origin = this.options.webOrigin;
    if (!port || origin === null) return;
    const pending = port.unsentClaims(origin, accountId);
    for (const claimId of pending) {
      if (this.token !== token || this.state.status !== "signed-in") return;
      const reply = await this.request(
        "POST",
        "/api/v1/account/trial/claims",
        token,
        JSON.stringify({ claimId }),
      );
      if (this.token !== token || this.state.status !== "signed-in") return;
      if (reply.kind !== "ok") continue;
      const parsedTrial = parseAccountTrial(reply.json);
      if (parsedTrial !== null) {
        const trialChanged = JSON.stringify(parsedTrial) !== JSON.stringify(this.trial);
        this.trial = parsedTrial;
        if (trialChanged && this.state.status === "signed-in") {
          this.options.sessions.save(
            this.storedSession(token, this.state.user, this.state.entitlements.plan),
          );
        }
      }
      port.markClaimsSent(origin, accountId, [claimId]);
      this.notifyTrialChange();
    }
  }

  private storedSession(token: string, user: AccountUser, plan: AccountPlan | null): StoredSession {
    return {
      token,
      user,
      plan,
      ...(this.accountId !== null ? { userId: this.accountId } : {}),
      ...(this.trial !== null ? { trial: this.trial } : {}),
    };
  }

  private notifyTrialChange(): void {
    for (const listener of this.trialListeners) listener();
  }

  private endRejectedSession(token: string): void {
    if (this.token !== token) return;
    log("info", "account.session.rejected");
    this.forgetSession();
    this.set({ status: "signed-out", lastFailure: null });
  }

  private forgetSession(): void {
    this.token = null;
    this.accountId = null;
    this.trial = null;
    this.options.sessions.save(null);
    this.notifyTrialChange();
  }

  /**
   * Cloud Sync's binding: the signed-in account id plus the deployment origin,
   * or `null` when signed out or the id has not been read yet. The token stays
   * private; `syncPost` is the only authenticated call sync can make.
   */
  syncBinding(): { userId: string; deploymentOrigin: string } | null {
    if (
      this.token === null ||
      this.accountId === null ||
      this.options.webOrigin === null ||
      this.state.status !== "signed-in"
    ) {
      return null;
    }
    return { userId: this.accountId, deploymentOrigin: this.options.webOrigin };
  }

  /** Makes one authenticated POST to the web origin's `/api/v1/*` proxy for sync. */
  async syncPost(path: string, body: unknown): Promise<AccountApiReply> {
    if (this.token === null) return { kind: "rejected" };
    return this.request("POST", path, this.token, JSON.stringify(body));
  }

  /** Uploads a raw session-events blob; returns the server storage id. */
  async syncUploadBlob(
    docId: string,
    bytes: Uint8Array,
    profileSlug?: string,
  ): Promise<{ kind: "ok"; storageId: string } | { kind: "rejected" } | { kind: "unavailable" }> {
    if (this.token === null) return { kind: "rejected" };
    if (this.options.webOrigin === null) return { kind: "unavailable" };
    const query = new URLSearchParams({ docId });
    if (profileSlug !== undefined) query.set("profileSlug", profileSlug);
    try {
      const response = await this.fetchFn(
        `${this.options.webOrigin}/api/v1/sync/blob/upload?${query.toString()}`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${this.token}`,
            accept: "application/json",
            "content-type": "application/octet-stream",
            origin: "yui:/",
          },
          body: bytes.slice().buffer as ArrayBuffer,
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        },
      );
      if (response.status === 401) return { kind: "rejected" };
      if (!response.ok) return { kind: "unavailable" };
      const json = (await response.json()) as { storageId?: unknown };
      if (typeof json.storageId !== "string") return { kind: "unavailable" };
      return { kind: "ok", storageId: json.storageId };
    } catch {
      return { kind: "unavailable" };
    }
  }

  /** Downloads a raw session-events blob by its server storage id. */
  async syncDownloadBlob(
    storageId: string,
  ): Promise<
    | { kind: "ok"; bytes: Uint8Array }
    | { kind: "missing" }
    | { kind: "rejected" }
    | { kind: "unavailable" }
  > {
    if (this.token === null) return { kind: "rejected" };
    if (this.options.webOrigin === null) return { kind: "unavailable" };
    try {
      const response = await this.fetchFn(
        `${this.options.webOrigin}/api/v1/sync/blob/download?storageId=${encodeURIComponent(storageId)}`,
        {
          method: "GET",
          headers: {
            authorization: `Bearer ${this.token}`,
            accept: "application/octet-stream",
            origin: "yui:/",
          },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        },
      );
      if (response.status === 401) return { kind: "rejected" };
      if (response.status === 404) return { kind: "missing" };
      if (!response.ok) return { kind: "unavailable" };
      return { kind: "ok", bytes: new Uint8Array(await response.arrayBuffer()) };
    } catch {
      return { kind: "unavailable" };
    }
  }

  private async request(
    method: "GET" | "POST",
    path: string,
    token: string,
    body?: string,
  ): Promise<AccountApiReply> {
    if (this.options.webOrigin === null) return { kind: "unavailable" };
    try {
      const response = await this.fetchFn(`${this.options.webOrigin}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/json",
          // What the Electron client sends; the server trusts it (ADR-0059).
          origin: "yui:/",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (response.status === 401) return { kind: "rejected" };
      if (!response.ok) return { kind: "unavailable" };
      try {
        return { kind: "ok", json: await response.json() };
      } catch {
        return { kind: "unavailable" };
      }
    } catch {
      return { kind: "unavailable" };
    }
  }

  private fail(failure: AccountSignInFailure): void {
    this.set({ status: "signed-out", lastFailure: failure });
  }

  private set(next: AccountState, expire?: () => void, ms?: number): void {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    this.state = next;
    if (expire && ms !== undefined) {
      this.timer = this.clock.setTimeout(() => {
        this.timer = null;
        expire();
      }, ms);
    }
    const snapshot = this.get();
    for (const listener of this.listeners) listener(snapshot);
  }
}

function entitlementsOf(plan: AccountPlan | null): AccountEntitlements {
  // Nothing counts Cloud questions yet (ADR-0053), so there is no number to show.
  return { plan, cloud: { status: "untracked" } };
}

/** A pasted value, or a whole `yui://auth/callback#token=<value>` link, reduced to the value. */
function normalizePasted(raw: string): string {
  const text = raw.trim();
  const marker = text.indexOf("#token=");
  return marker === -1 ? text : text.slice(marker + "#token=".length).trim();
}

function userOf(json: unknown): { user: AccountUser; id: string | null } | null {
  if (typeof json !== "object" || json === null) return null;
  const user = (json as { user?: unknown }).user;
  if (typeof user !== "object" || user === null) return null;
  const { id, email, name } = user as { id?: unknown; email?: unknown; name?: unknown };
  if (typeof email !== "string") return null;
  return {
    user: { email, name: typeof name === "string" && name.length > 0 ? name : null },
    id: typeof id === "string" && id.length > 0 ? id : null,
  };
}

function userIdOf(json: unknown): string | null {
  if (typeof json !== "object" || json === null) return null;
  const user = (json as { user?: unknown }).user;
  if (typeof user !== "object" || user === null) return null;
  const { id } = user as { id?: unknown };
  return typeof id === "string" && id.length > 0 ? id : null;
}

/** `trial` of `GET /api/v1/account`, or `null` when absent or unrecognized. */
function trialOf(json: unknown): AccountTrial | null {
  if (typeof json !== "object" || json === null) return null;
  return parseAccountTrial((json as { trial?: unknown }).trial);
}

/** `plan` of `GET /api/v1/account` (`accountViewSchema`), or `null` when absent or unrecognized. */
function planOf(json: unknown): AccountPlan | null {
  if (typeof json !== "object" || json === null) return null;
  const plan = (json as { plan?: unknown }).plan;
  if (typeof plan !== "object" || plan === null) return null;
  const { kind, status, trialEndsAt } = plan as Record<string, unknown>;
  if (kind !== "license" && kind !== "cloud") return null;
  if (status !== "trial" && status !== "active" && status !== "canceled") return null;
  const parsed = typeof trialEndsAt === "string" ? Date.parse(trialEndsAt) : Number.NaN;
  return { kind, status, trialEndsAt: Number.isNaN(parsed) ? null : parsed };
}
