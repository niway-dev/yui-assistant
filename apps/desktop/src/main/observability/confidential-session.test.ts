import { describe, expect, it } from "vitest";
import { createConfidentialSessionTracker } from "./confidential-session";

/** Resolves/rejects only when the test calls the returned control functions. */
function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("createConfidentialSessionTracker", () => {
  it("is inactive with no session started", () => {
    const tracker = createConfidentialSessionTracker(() => Promise.resolve(false));
    expect(tracker.isActive()).toBe(false);
  });

  it("is active for a confidential profile once the read resolves", async () => {
    const tracker = createConfidentialSessionTracker(() => Promise.resolve(true));
    await tracker.onSessionStarted("work");
    expect(tracker.isActive()).toBe(true);
  });

  it("is inactive for a non-confidential profile once the read resolves", async () => {
    const tracker = createConfidentialSessionTracker(() => Promise.resolve(false));
    await tracker.onSessionStarted("personal");
    expect(tracker.isActive()).toBe(false);
  });

  it("is active while the read is still pending, even for a profile that will turn out not to be confidential", async () => {
    const { promise, resolve } = deferred<boolean>();
    const tracker = createConfidentialSessionTracker(() => promise);
    const started = tracker.onSessionStarted("personal");
    expect(tracker.isActive()).toBe(true);
    resolve(false);
    await started;
    expect(tracker.isActive()).toBe(false);
  });

  it("stays active forever once the read rejects", async () => {
    const { promise, reject } = deferred<boolean>();
    const tracker = createConfidentialSessionTracker(() => promise);
    const started = tracker.onSessionStarted("personal");
    reject(new Error("profile unreadable"));
    await started;
    expect(tracker.isActive()).toBe(true);
  });

  it("goes inactive again once the session closes", async () => {
    const tracker = createConfidentialSessionTracker(() => Promise.resolve(true));
    await tracker.onSessionStarted("work");
    expect(tracker.isActive()).toBe(true);
    tracker.onSessionClosed();
    expect(tracker.isActive()).toBe(false);
  });

  it("stays active for an empty profile slug when the read rejects on it", async () => {
    // Mirrors `index.ts`'s call site: a missing/empty `profileSlug` is always
    // passed through to the tracker (never skipped), so a read that cannot
    // find a profile for it must fail closed exactly like any other
    // unreadable profile.
    const tracker = createConfidentialSessionTracker(async (profileSlug) => {
      if (!profileSlug) throw new Error("confidential-session: profile not found");
      return false;
    });
    await tracker.onSessionStarted("");
    expect(tracker.isActive()).toBe(true);
  });

  it("closing while a read is still pending leaves the tracker inactive even after that read resolves", async () => {
    const { promise, resolve } = deferred<boolean>();
    const tracker = createConfidentialSessionTracker(() => promise);
    const started = tracker.onSessionStarted("work");
    tracker.onSessionClosed();
    expect(tracker.isActive()).toBe(false);
    resolve(true);
    await started;
    expect(tracker.isActive()).toBe(false);
  });
});
