import { randomInt } from "node:crypto";
import type {
  AccountDemoOutcome,
  AccountSignInFailure,
  AccountSnapshot,
  AccountState,
  AccountUser,
  AccountWebTarget,
} from "@shared/types";
import { log } from "../observability/log";
import type { AccountService } from "./account-service";
import type { AccountStore, PersistedAccount } from "./account-store";

/** How long the browser has to come back before the wait gives up. */
export const WAIT_BROWSER_MS = 3 * 60 * 1000;
/** How long a device code stays valid. */
export const DEVICE_CODE_MS = 10 * 60 * 1000;
export const VERIFICATION_URL = "askyui.app/activate";
export const TRIAL_QUESTIONS = 30;
export const DEMO_USER: AccountUser = { email: "diego@nw.pe", name: "Diego Paz" };

/** Time and randomness, injected so the state machine is testable without waiting. */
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

/** No vowels or look-alikes (0/O, 1/I), so a code read aloud or typed by hand is unambiguous. */
const CODE_ALPHABET = "BCDFGHJKLMNPQRSTVWXZ";

/** `WDJB-MJHT`: 8 characters, a dash in the middle. */
export function randomDeviceCode(): string {
  const pick = (): string =>
    Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
  return `${pick()}-${pick()}`;
}

export interface SimulatedAccountOptions {
  store: AccountStore;
  clock?: AccountClock;
  randomCode?: () => string;
}

/**
 * The account as a pure state machine, with no network and no browser.
 *
 * `startSignIn` and `openWeb` only write a log line: askyui.app has no sign-in
 * or billing pages yet. The person walks the flow with the demo outcomes (the design's
 * "Demo:" buttons). Only a signed-in account is persisted, so a relaunch keeps
 * it; a half-finished sign-in never survives a restart.
 */
export class SimulatedAccountAdapter implements AccountService {
  readonly simulated = true;
  private state: AccountState;
  private timer: unknown = null;
  private readonly listeners = new Set<(snapshot: AccountSnapshot) => void>();
  private readonly clock: AccountClock;
  private readonly randomCode: () => string;
  private readonly store: AccountStore;

  constructor(options: SimulatedAccountOptions) {
    this.store = options.store;
    this.clock = options.clock ?? SYSTEM_CLOCK;
    this.randomCode = options.randomCode ?? randomDeviceCode;
    const saved = this.store.load();
    this.state = saved
      ? { status: "signed-in", user: saved.user, entitlements: saved.entitlements }
      : { status: "signed-out", lastFailure: null };
  }

  get(): AccountSnapshot {
    return { state: this.state, simulated: true };
  }

  startSignIn(): AccountSnapshot {
    if (this.state.status === "signed-in") return this.get();
    log("info", "account.sign-in.start", { simulated: true, openedBrowser: false });
    const expiresAt = this.clock.now() + WAIT_BROWSER_MS;
    this.setPending({ status: "waiting-browser", expiresAt }, WAIT_BROWSER_MS, "no-response");
    return this.get();
  }

  useCode(): AccountSnapshot {
    if (this.state.status === "signed-in") return this.get();
    log("info", "account.sign-in.device-code", { simulated: true });
    const expiresAt = this.clock.now() + DEVICE_CODE_MS;
    this.setPending(
      {
        status: "device-code",
        code: this.randomCode(),
        verificationUrl: VERIFICATION_URL,
        expiresAt,
      },
      DEVICE_CODE_MS,
      "code-expired",
    );
    return this.get();
  }

  cancelSignIn(): AccountSnapshot {
    if (this.state.status === "waiting-browser" || this.state.status === "device-code") {
      this.set({ status: "signed-out", lastFailure: null });
    }
    return this.get();
  }

  signOut(): AccountSnapshot {
    if (this.state.status === "signed-in") {
      log("info", "account.sign-out", { simulated: true });
    }
    this.set({ status: "signed-out", lastFailure: null });
    return this.get();
  }

  openWeb(target: AccountWebTarget): void {
    // Simulated: askyui.app has no account pages to open yet.
    log("info", "account.open-web", { simulated: true, target, openedBrowser: false });
  }

  demo(outcome: AccountDemoOutcome): AccountSnapshot {
    const current = this.state;
    switch (outcome) {
      case "authorize":
        this.signIn(30, "trial");
        break;
      case "authorize-trial-used":
        this.signIn(0, "trial-used");
        break;
      case "cancel-on-web":
        if (current.status !== "signed-in") this.fail("cancelled");
        break;
      case "no-response":
        if (current.status !== "signed-in") this.fail("no-response");
        break;
      case "offline":
        if (current.status !== "signed-in") this.fail("offline");
        break;
      case "use-one-question":
        if (current.status === "signed-in" && current.entitlements.cloud.questionsLeft > 0) {
          this.setQuestionsLeft(current.entitlements.cloud.questionsLeft - 1);
        }
        break;
      case "use-up-trial":
        if (current.status === "signed-in") this.setQuestionsLeft(0);
        break;
    }
    return this.get();
  }

  onChange(listener: (snapshot: AccountSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private signIn(questionsLeft: number, status: "trial" | "trial-used"): void {
    this.set({
      status: "signed-in",
      user: DEMO_USER,
      entitlements: {
        cloud: { status, questionsLeft, questionsIncluded: TRIAL_QUESTIONS, renewsAt: null },
        pro: false,
      },
    });
  }

  /** Only the trial is modelled: when the free questions run out the status flips to `trial-used`. */
  private setQuestionsLeft(questionsLeft: number): void {
    if (this.state.status !== "signed-in") return;
    const { cloud } = this.state.entitlements;
    if (cloud.status !== "trial" && cloud.status !== "trial-used") return;
    this.set({
      ...this.state,
      entitlements: {
        ...this.state.entitlements,
        cloud: {
          ...cloud,
          questionsLeft,
          status: questionsLeft === 0 ? "trial-used" : "trial",
        },
      },
    });
  }

  private fail(failure: AccountSignInFailure): void {
    this.set({ status: "signed-out", lastFailure: failure });
  }

  private setPending(next: AccountState, ms: number, onExpire: AccountSignInFailure): void {
    this.set(next, () => this.fail(onExpire), ms);
  }

  private set(next: AccountState, expire?: () => void, ms?: number): void {
    this.clearTimer();
    this.state = next;
    if (expire && ms !== undefined) {
      this.timer = this.clock.setTimeout(() => {
        this.timer = null;
        expire();
      }, ms);
    }
    this.persist();
    const snapshot = this.get();
    for (const listener of this.listeners) listener(snapshot);
  }

  private clearTimer(): void {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
  }

  private persist(): void {
    const persisted: PersistedAccount | null =
      this.state.status === "signed-in"
        ? { user: this.state.user, entitlements: this.state.entitlements }
        : null;
    this.store.save(persisted);
  }
}
