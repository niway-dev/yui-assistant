import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ipcMain } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CallRecapFile } from "@invisible-assistant/overlay-core/call-recap";
import type { CallRecapRunOutcome } from "@invisible-assistant/overlay-core/call-recap-run";
import { writeCallRecapVersion } from "@invisible-assistant/overlay-core/call-recap-store";
import {
  closeSession,
  createSession,
  updateSessionMetadata,
} from "@invisible-assistant/overlay-core/session-store";
import { IPC_CHANNELS, type CallRecapView } from "@shared/types";
import { CallRecapRunner } from "../call-recap/call-recap-runner";
import { registerCallRecapIpc } from "./call-recap.ipc";

vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn() },
}));

type Handler = (event: unknown, ...args: unknown[]) => unknown;

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  let handler: Handler | undefined;
  for (const call of vi.mocked(ipcMain.handle).mock.calls) {
    if (call[0] === channel) handler = call[1] as Handler;
  }
  if (!handler) throw new Error(`no handler registered for ${channel}`);
  return handler({}, ...args) as Promise<T>;
}

let sessionsRoot: string;
let release: (() => void) | null;
let runs: number;

function file(version: number, summary: string): CallRecapFile {
  return {
    version,
    createdAt: version,
    engine: { tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "qwen" },
    coversParts: [0],
    segmentKeys: ["1000:me"],
    markerKeys: [],
    body: {
      summary,
      decisions: [],
      open_items: [],
      action_items: [],
      questions_asked_to_yui: [],
      checklist: [],
    },
  };
}

beforeEach(async () => {
  sessionsRoot = await mkdtemp(join(tmpdir(), "desktop-call-recap-ipc-"));
  await createSession(sessionsRoot, { profileSlug: "acme", sessionId: "s1", startedAt: 1 });
  await closeSession(sessionsRoot, "s1", 2);
  release = null;
  runs = 0;
  vi.mocked(ipcMain.handle).mockClear();
  const runner = new CallRecapRunner({
    sessionsRoot,
    profilesRoot: sessionsRoot,
    resolveProvider: async () => {
      throw new Error("unused");
    },
    runRecap: () =>
      new Promise<CallRecapRunOutcome>((resolve) => {
        runs += 1;
        release = () => resolve({ kind: "skipped", reason: "not-pending" });
      }),
  });
  registerCallRecapIpc({ sessionsRoot, runner });
});

afterEach(async () => {
  release?.();
  await rm(sessionsRoot, { recursive: true, force: true });
});

const get = (id: unknown, version?: unknown) =>
  invoke<CallRecapView>(IPC_CHANNELS.callRecapGet, id, version);

describe("call recap IPC", () => {
  it("answers not-started and no recap for a call from before recaps existed", async () => {
    expect(await get("s1")).toEqual({
      state: { latestVersion: 0, status: "not-started", attempts: 0 },
      recap: null,
      versions: [],
    });
  });

  it("returns the latest version by default and an older one by number", async () => {
    await writeCallRecapVersion(sessionsRoot, "s1", file(1, "first"));
    await writeCallRecapVersion(sessionsRoot, "s1", file(2, "second"));
    await updateSessionMetadata(sessionsRoot, "s1", (m) => ({
      ...m,
      recap: { latestVersion: 2, status: "complete", attempts: 1, completedAt: 5 },
    }));
    const latest = await get("s1");
    expect(latest.versions).toEqual([1, 2]);
    expect(latest.recap?.version).toBe(2);
    expect((await get("s1", 1)).recap?.version).toBe(1);
    expect(await invoke(IPC_CHANNELS.callRecapListVersions, "s1")).toEqual([1, 2]);
  });

  it("rejects a session id that could climb out of the sessions folder, and a bad version", async () => {
    await expect(get("../etc")).rejects.toThrow(/valid session id/);
    await expect(get("s1", -1)).rejects.toThrow(/version/);
    await expect(get("s1", "2")).rejects.toThrow(/version/);
  });

  it("regenerate is single flight: two quick clicks start one run", async () => {
    const first = await invoke(IPC_CHANNELS.callRecapRegenerate, "s1");
    const second = await invoke(IPC_CHANNELS.callRecapRegenerate, "s1");
    expect(first).toEqual({ started: true });
    expect(second).toEqual({ started: false });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(runs).toBe(1);
    // While it runs, the page sees it generating.
    expect((await get("s1")).state.status).toBe("generating");
  });

  it("ensure queues pending recaps and validates the ids it is given", async () => {
    await updateSessionMetadata(sessionsRoot, "s1", (m) => ({
      ...m,
      recap: { latestVersion: 0, status: "pending", attempts: 0 },
    }));
    expect(await invoke(IPC_CHANNELS.callRecapEnsure, ["s1"])).toEqual({ queued: ["s1"] });
    await expect(invoke(IPC_CHANNELS.callRecapEnsure, ["../x"])).rejects.toThrow(/valid session/);
  });
});
