import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CallRecapState } from "@invisible-assistant/overlay-core/call-recap";
import type { CallRecapRunOutcome } from "@invisible-assistant/overlay-core/call-recap-run";
import {
  closeSession,
  createSession,
  readSessionMetadata,
  updateSessionMetadata,
} from "@invisible-assistant/overlay-core/session-store";
import { CallRecapRunner, type CallRecapRunnerDeps } from "./call-recap-runner";

// The code under test needs no window; loading its imports must not need Electron.
vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

let sessionsRoot: string;

beforeEach(async () => {
  sessionsRoot = await mkdtemp(join(tmpdir(), "desktop-call-recap-runner-"));
});

afterEach(async () => {
  await rm(sessionsRoot, { recursive: true, force: true });
});

async function closedCall(id: string, recap?: CallRecapState): Promise<string> {
  await createSession(sessionsRoot, { profileSlug: "acme", sessionId: id, startedAt: 1 });
  await closeSession(sessionsRoot, id, 2);
  if (recap) await updateSessionMetadata(sessionsRoot, id, (m) => ({ ...m, recap }));
  return id;
}

/** A run that stays open until the test releases it, recording the order calls start in. */
function gatedRuns() {
  const started: string[] = [];
  const releases = new Map<string, () => void>();
  const runRecap = vi.fn(
    (sessionId: string): Promise<CallRecapRunOutcome> =>
      new Promise((resolve) => {
        started.push(sessionId);
        releases.set(sessionId, () =>
          resolve({ kind: "complete", version: 1, structured: true, droppedEvidence: 0 }),
        );
      }),
  );
  return { started, releases, runRecap };
}

function runner(overrides: Partial<CallRecapRunnerDeps>): CallRecapRunner {
  return new CallRecapRunner({
    sessionsRoot,
    profilesRoot: sessionsRoot,
    resolveProvider: async () => {
      throw new Error("not used: runRecap is injected");
    },
    ...overrides,
  });
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("CallRecapRunner", () => {
  it("regenerate is single flight per call: a second click while it runs starts nothing", async () => {
    await closedCall("a", { latestVersion: 1, status: "complete", attempts: 1 });
    const gate = gatedRuns();
    const recaps = runner({ runRecap: gate.runRecap });

    expect(await recaps.regenerate("a")).toEqual({ started: true });
    expect(await recaps.regenerate("a")).toEqual({ started: false });
    await flush();
    expect(gate.runRecap).toHaveBeenCalledTimes(1);
    expect((await readSessionMetadata(sessionsRoot, "a"))?.recap).toEqual({
      latestVersion: 1,
      status: "pending",
      attempts: 0,
    });
    gate.releases.get("a")!();
    await flush();
    expect(recaps.isScheduled("a")).toBe(false);
    expect(await recaps.regenerate("a")).toEqual({ started: true });
  });

  it("runs recaps one at a time, so a local model never gets two at once", async () => {
    await closedCall("a", { latestVersion: 0, status: "pending", attempts: 0 });
    await closedCall("b", { latestVersion: 0, status: "pending", attempts: 0 });
    const gate = gatedRuns();
    const recaps = runner({ runRecap: gate.runRecap });

    const queued = await recaps.ensurePending();
    expect(queued.sort()).toEqual(["a", "b"]);
    await flush();
    expect(gate.started).toHaveLength(1);
    gate.releases.get(gate.started[0]!)!();
    await flush();
    expect(gate.started).toHaveLength(2);
  });

  it("refuses to regenerate a call that is still open", async () => {
    await createSession(sessionsRoot, { profileSlug: "acme", sessionId: "open", startedAt: 1 });
    const gate = gatedRuns();
    expect(await runner({ runRecap: gate.runRecap }).regenerate("open")).toEqual({
      started: false,
    });
  });

  it("ensurePending leaves a call whose digest is running to run after it", async () => {
    await closedCall("a", { latestVersion: 0, status: "pending", attempts: 0 });
    const gate = gatedRuns();
    const recaps = runner({ runRecap: gate.runRecap, isDigestRunning: (id) => id === "a" });
    expect(await recaps.ensurePending()).toEqual([]);
  });

  it("ensurePending settles a recap stuck at the attempt cap as failed instead of retrying", async () => {
    await closedCall("a", { latestVersion: 0, status: "generating", attempts: 3 });
    const gate = gatedRuns();
    expect(await runner({ runRecap: gate.runRecap }).ensurePending()).toEqual([]);
    expect((await readSessionMetadata(sessionsRoot, "a"))?.recap).toMatchObject({
      status: "failed",
      lastError: "recap: interrupted before it finished.",
    });
  });

  it("ensurePending skips complete, refused and not-started recaps", async () => {
    await closedCall("done", { latestVersion: 1, status: "complete", attempts: 1 });
    await closedCall("refused", { latestVersion: 0, status: "refused", attempts: 1 });
    await closedCall("old");
    const gate = gatedRuns();
    expect(await runner({ runRecap: gate.runRecap }).ensurePending()).toEqual([]);
  });

  it("reports generating only while it holds the call; a stale mark reads as pending", async () => {
    await closedCall("a", { latestVersion: 0, status: "pending", attempts: 0 });
    const gate = gatedRuns();
    const recaps = runner({ runRecap: gate.runRecap });
    const stale: CallRecapState = { latestVersion: 0, status: "generating", attempts: 1 };
    expect(recaps.viewState(stale, "a").status).toBe("pending");
    await recaps.ensurePending();
    expect(recaps.viewState({ ...stale, status: "pending" }, "a").status).toBe("generating");
  });

  it("aborts the running call at quit and starts nothing queued after it", async () => {
    await closedCall("a", { latestVersion: 0, status: "pending", attempts: 0 });
    await closedCall("b", { latestVersion: 0, status: "pending", attempts: 0 });
    let signal: AbortSignal | undefined;
    const runRecap = vi.fn(
      (_id: string, deps: { signal?: AbortSignal }): Promise<CallRecapRunOutcome> =>
        new Promise((resolve) => {
          signal = deps.signal;
          deps.signal?.addEventListener("abort", () =>
            resolve({ kind: "error", message: "cancelled" }),
          );
        }),
    );
    const recaps = runner({ runRecap });
    await recaps.ensurePending();
    await flush();
    recaps.abortAll();
    await flush();
    expect(signal?.aborted).toBe(true);
    expect(runRecap).toHaveBeenCalledTimes(1);
  });

  it("cancel stops the running recap of a continued call, and a queued one skips while the call is open", async () => {
    await closedCall("a", { latestVersion: 0, status: "pending", attempts: 0 });
    await closedCall("b", { latestVersion: 0, status: "pending", attempts: 0 });
    const signals = new Map<string, AbortSignal | undefined>();
    const runRecap = vi.fn(
      (id: string, deps: { signal?: AbortSignal }): Promise<CallRecapRunOutcome> =>
        new Promise((resolve) => {
          signals.set(id, deps.signal);
          deps.signal?.addEventListener("abort", () =>
            resolve({ kind: "error", message: "cancelled" }),
          );
        }),
    );
    const recaps = runner({ runRecap });
    void recaps.runAfterDigest("a");
    void recaps.runAfterDigest("b");
    await flush();
    expect(runRecap).toHaveBeenCalledTimes(1);
    // "b" is continued while it waits; "a" (running) is not touched by that.
    recaps.cancel("b");
    expect(signals.get("a")?.aborted).toBe(false);
    recaps.cancel("a");
    await flush();
    await flush();
    expect(signals.get("a")?.aborted).toBe(true);
    expect(runRecap).toHaveBeenCalledTimes(1);
    expect(recaps.isScheduled("b")).toBe(false);
    expect((await readSessionMetadata(sessionsRoot, "b"))?.recap?.status).toBe("pending");
  });

  it("at quit, the close still marks the recap pending and running after the digest starts nothing", async () => {
    await closedCall("a");
    const gate = gatedRuns();
    const recaps = runner({ runRecap: gate.runRecap });
    recaps.abortAll();
    await recaps.markPendingAtClose("a");
    await recaps.runAfterDigest("a");
    expect(gate.runRecap).not.toHaveBeenCalled();
    expect((await readSessionMetadata(sessionsRoot, "a"))?.recap).toMatchObject({
      status: "pending",
      attempts: 0,
    });
  });

  it("reports each outcome, and a run that throws as an error rather than throwing", async () => {
    await closedCall("a", { latestVersion: 0, status: "pending", attempts: 0 });
    const finished: [string, CallRecapRunOutcome][] = [];
    const recaps = runner({
      runRecap: async () => {
        throw new Error("disk full");
      },
      onFinished: (id, outcome) => finished.push([id, outcome]),
    });
    await recaps.runAfterDigest("a");
    expect(finished).toEqual([["a", { kind: "error", message: "disk full" }]]);
  });
});
