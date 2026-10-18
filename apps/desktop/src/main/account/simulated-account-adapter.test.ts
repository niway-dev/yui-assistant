import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountSnapshot } from "@shared/types";
import { AccountFileStore, type AccountStore, type PersistedAccount } from "./account-store";
import {
  DEVICE_CODE_MS,
  SimulatedAccountAdapter,
  WAIT_BROWSER_MS,
  randomDeviceCode,
  type AccountClock,
} from "./simulated-account-adapter";

/** In-memory store that records every save. */
class MemoryStore implements AccountStore {
  saved: PersistedAccount | null = null;
  saves: Array<PersistedAccount | null> = [];
  load(): PersistedAccount | null {
    return this.saved;
  }
  save(account: PersistedAccount | null): void {
    this.saved = account;
    this.saves.push(account);
  }
}

const fakeClock: AccountClock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

let store: MemoryStore;
let adapter: SimulatedAccountAdapter;
let snapshots: AccountSnapshot[];

function create(): SimulatedAccountAdapter {
  const next = new SimulatedAccountAdapter({
    store,
    clock: fakeClock,
    randomCode: () => "WDJB-MJHT",
  });
  next.onChange((snapshot) => snapshots.push(snapshot));
  return next;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
  store = new MemoryStore();
  snapshots = [];
  adapter = create();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("sign-in state machine", () => {
  it("starts signed out with no failure and says it is simulated", () => {
    expect(adapter.get()).toEqual({
      state: { status: "signed-out", lastFailure: null },
      simulated: true,
    });
  });

  it("startSignIn waits for the browser and gives up after 3 minutes with no-response", () => {
    adapter.startSignIn();
    expect(adapter.get().state).toEqual({
      status: "waiting-browser",
      expiresAt: 1_000_000 + WAIT_BROWSER_MS,
    });
    vi.advanceTimersByTime(WAIT_BROWSER_MS - 1);
    expect(adapter.get().state.status).toBe("waiting-browser");
    vi.advanceTimersByTime(1);
    expect(adapter.get().state).toEqual({ status: "signed-out", lastFailure: "no-response" });
    expect(snapshots.at(-1)?.state.status).toBe("signed-out");
  });

  it("useCode shows a formatted code for 10 minutes, then code-expired", () => {
    adapter.startSignIn();
    adapter.useCode();
    expect(adapter.get().state).toEqual({
      status: "device-code",
      code: "WDJB-MJHT",
      verificationUrl: "askyui.app/activate",
      expiresAt: 1_000_000 + DEVICE_CODE_MS,
    });
    // The 3-minute browser wait was replaced, it must not fire any more.
    vi.advanceTimersByTime(WAIT_BROWSER_MS);
    expect(adapter.get().state.status).toBe("device-code");
    vi.advanceTimersByTime(DEVICE_CODE_MS - WAIT_BROWSER_MS);
    expect(adapter.get().state).toEqual({ status: "signed-out", lastFailure: "code-expired" });
  });

  it("useCode works from signed-out (Get a new code / Use a code instead)", () => {
    adapter.useCode();
    expect(adapter.get().state.status).toBe("device-code");
  });

  it("cancelSignIn returns to signed-out without a failure and stops the timer", () => {
    adapter.startSignIn();
    adapter.cancelSignIn();
    expect(adapter.get().state).toEqual({ status: "signed-out", lastFailure: null });
    const count = snapshots.length;
    vi.advanceTimersByTime(WAIT_BROWSER_MS * 2);
    expect(snapshots.length).toBe(count);
  });

  it("cancelSignIn keeps a previous failure message untouched when nothing is pending", () => {
    adapter.demo("offline");
    adapter.cancelSignIn();
    expect(adapter.get().state).toEqual({ status: "signed-out", lastFailure: "offline" });
  });

  it("never makes a network call or opens a browser", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    adapter.startSignIn();
    adapter.openWeb("manage");
    adapter.useCode();
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("demo outcomes", () => {
  it("authorize signs in a Cloud trial with 30 of 30 questions and persists it", () => {
    adapter.startSignIn();
    adapter.demo("authorize");
    expect(adapter.get().state).toEqual({
      status: "signed-in",
      user: { email: "diego@nw.pe", name: "Diego Paz" },
      entitlements: {
        cloud: { status: "trial", questionsLeft: 30, questionsIncluded: 30, renewsAt: null },
        pro: false,
      },
    });
    expect(store.saved?.user.email).toBe("diego@nw.pe");
    // The pending 3-minute timer must not sign the person out later.
    vi.advanceTimersByTime(WAIT_BROWSER_MS * 2);
    expect(adapter.get().state.status).toBe("signed-in");
  });

  it("authorize-trial-used signs in with trial-used and 0 questions", () => {
    adapter.demo("authorize-trial-used");
    const state = adapter.get().state;
    expect(state.status === "signed-in" && state.entitlements.cloud).toMatchObject({
      status: "trial-used",
      questionsLeft: 0,
    });
  });

  it.each([
    ["cancel-on-web", "cancelled"],
    ["no-response", "no-response"],
    ["offline", "offline"],
  ] as const)("%s ends the attempt with %s", (outcome, failure) => {
    adapter.startSignIn();
    adapter.demo(outcome);
    expect(adapter.get().state).toEqual({ status: "signed-out", lastFailure: failure });
  });

  it("failure outcomes do not sign out a signed-in account", () => {
    adapter.demo("authorize");
    adapter.demo("offline");
    expect(adapter.get().state.status).toBe("signed-in");
  });

  it("use-one-question decrements and flips to trial-used at 0", () => {
    adapter.demo("authorize");
    adapter.demo("use-one-question");
    let state = adapter.get().state;
    expect(state.status === "signed-in" && state.entitlements.cloud.questionsLeft).toBe(29);
    for (let i = 0; i < 28; i += 1) adapter.demo("use-one-question");
    state = adapter.get().state;
    expect(state.status === "signed-in" && state.entitlements.cloud).toMatchObject({
      questionsLeft: 1,
      status: "trial",
    });
    adapter.demo("use-one-question");
    state = adapter.get().state;
    expect(state.status === "signed-in" && state.entitlements.cloud).toMatchObject({
      questionsLeft: 0,
      status: "trial-used",
    });
    adapter.demo("use-one-question");
    state = adapter.get().state;
    expect(state.status === "signed-in" && state.entitlements.cloud.questionsLeft).toBe(0);
  });

  it("use-up-trial goes straight to 0 and trial-used", () => {
    adapter.demo("authorize");
    adapter.demo("use-up-trial");
    const state = adapter.get().state;
    expect(state.status === "signed-in" && state.entitlements.cloud).toMatchObject({
      questionsLeft: 0,
      status: "trial-used",
    });
  });

  it("question outcomes do nothing while signed out", () => {
    adapter.demo("use-up-trial");
    expect(adapter.get().state).toEqual({ status: "signed-out", lastFailure: null });
  });
});

describe("signOut and persistence", () => {
  it("signOut returns to signed-out and forgets the stored account", () => {
    adapter.demo("authorize");
    adapter.signOut();
    expect(adapter.get().state).toEqual({ status: "signed-out", lastFailure: null });
    expect(store.saved).toBeNull();
  });

  it("only a signed-in account is stored; a pending sign-in is not", () => {
    adapter.startSignIn();
    expect(store.saves.every((saved) => saved === null)).toBe(true);
    adapter.demo("authorize");
    expect(store.saved).not.toBeNull();
  });

  it("a relaunch restores the signed-in account", () => {
    adapter.demo("authorize");
    adapter.demo("use-one-question");
    const relaunched = create();
    const state = relaunched.get().state;
    expect(state.status).toBe("signed-in");
    expect(state.status === "signed-in" && state.entitlements.cloud.questionsLeft).toBe(29);
  });

  it("notifies listeners on every change and stops after unsubscribe", () => {
    const listener = vi.fn();
    const off = adapter.onChange(listener);
    adapter.startSignIn();
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    adapter.cancelSignIn();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("randomDeviceCode", () => {
  it("is 8 characters formatted like WDJB-MJHT", () => {
    for (let i = 0; i < 20; i += 1) expect(randomDeviceCode()).toMatch(/^[A-Z]{4}-[A-Z]{4}$/);
  });
});

describe("AccountFileStore", () => {
  let dir: string;
  beforeEach(async () => {
    vi.useRealTimers();
    dir = await mkdtemp(join(tmpdir(), "overlay-account-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("round-trips a signed-in account and forgets it on null", () => {
    const file = new AccountFileStore(join(dir, "account.json"));
    const account: PersistedAccount = {
      user: { email: "a@b.c", name: null },
      entitlements: {
        cloud: { status: "trial", questionsLeft: 3, questionsIncluded: 30, renewsAt: null },
        pro: false,
      },
    };
    file.save(account);
    expect(file.load()).toEqual(account);
    file.save(null);
    expect(file.load()).toBeNull();
  });

  it("treats a corrupt file as signed out", async () => {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(join(dir, "account.json"), "{not json", "utf8");
    expect(new AccountFileStore(join(dir, "account.json")).load()).toBeNull();
  });
});
