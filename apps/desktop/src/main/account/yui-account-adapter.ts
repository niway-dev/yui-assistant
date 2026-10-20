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
import { WEB_TARGET_PATHS, type AccountService } from "./account-service";
import type { BrowserSignIn } from "./browser-sign-in";
import type { SessionStore } from "./session-store";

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
}

/** The three ways a call to askyui.app can end, besides success. */
type Reply =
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
 * `safeStorage`); snapshots never contain it. Being offline never signs anyone
 * out: only a 401 or an empty session from the server does.
 */
export class YuiAccountAdapter implements AccountService {
  private state: AccountState;
  private token: string | null;
  private timer: unknown = null;
  private exchanging = false;
  private refreshing: Promise<void> | null = null;
  private lastRefreshAt = Number.NEGATIVE_INFINITY;
  private readonly listeners = new Set<(snapshot: AccountSnapshot) => void>();
  private readonly clock: AccountClock;
  private readonly fetchFn: typeof fetch;

  constructor(private readonly options: YuiAccountOptions) {
    this.clock = options.clock ?? SYSTEM_CLOCK;
    this.fetchFn = options.fetch ?? fetch;
    const saved = options.sessions.load();
    this.token = saved?.token ?? null;
    this.state = saved
      ? { status: "signed-in", user: saved.user, entitlements: entitlementsOf(saved.plan) }
      : { status: "signed-out", lastFailure: null };
  }

  get(): AccountSnapshot {
    return { state: this.state, canKeepSignIn: this.options.sessions.persistent };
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
      this.token = result.token;
      this.options.sessions.save({ token: result.token, user: result.user, plan: null });
      this.lastRefreshAt = Number.NEGATIVE_INFINITY;
      log("info", "account.sign-in.done", { source });
      this.set({ status: "signed-in", user: result.user, entitlements: entitlementsOf(null) });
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
    const user = session.kind === "ok" ? userOf(session.json) : null;
    if (user === null) {
      log("warn", "account.refresh.unexpected-session-shape");
      return;
    }

    const account = await this.request("GET", "/api/v1/account", token);
    if (account.kind === "rejected") {
      this.endRejectedSession(token);
      return;
    }
    if (this.token !== token || this.state.status !== "signed-in") return;
    const previousPlan = this.state.entitlements.plan;
    const plan = account.kind === "ok" ? planOf(account.json) : previousPlan;

    const next: AccountState = { status: "signed-in", user, entitlements: entitlementsOf(plan) };
    if (JSON.stringify(next) === JSON.stringify(this.state)) return;
    this.options.sessions.save({ token, user, plan });
    this.set(next);
  }

  private endRejectedSession(token: string): void {
    if (this.token !== token) return;
    log("info", "account.session.rejected");
    this.forgetSession();
    this.set({ status: "signed-out", lastFailure: null });
  }

  private forgetSession(): void {
    this.token = null;
    this.options.sessions.save(null);
  }

  private async request(
    method: "GET" | "POST",
    path: string,
    token: string,
    body?: string,
  ): Promise<Reply> {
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

function userOf(json: unknown): AccountUser | null {
  if (typeof json !== "object" || json === null) return null;
  const user = (json as { user?: unknown }).user;
  if (typeof user !== "object" || user === null) return null;
  const { email, name } = user as { email?: unknown; name?: unknown };
  if (typeof email !== "string") return null;
  return { email, name: typeof name === "string" && name.length > 0 ? name : null };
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
