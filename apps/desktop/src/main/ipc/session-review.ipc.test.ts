import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ipcMain } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS, emptySessionReview, type SessionReview } from "@shared/types";
import { registerSessionReviewIpc } from "./session-review.ipc";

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

beforeEach(async () => {
  sessionsRoot = await mkdtemp(join(tmpdir(), "overlay-session-review-ipc-"));
  await mkdir(join(sessionsRoot, "s1"));
  vi.mocked(ipcMain.handle).mockClear();
  registerSessionReviewIpc({ sessionsRoot });
});

afterEach(async () => {
  await rm(sessionsRoot, { recursive: true, force: true });
});

const get = (id: unknown) => invoke<SessionReview>(IPC_CHANNELS.sessionReviewGet, id);
const patch = (input: unknown) => invoke<SessionReview>(IPC_CHANNELS.sessionReviewPatch, input);

describe("session review (review.json)", () => {
  it("answers the empty review for a call nobody reviewed, without writing a file", async () => {
    expect(await get("s1")).toEqual(emptySessionReview());
    expect(await readdir(join(sessionsRoot, "s1"))).toEqual([]);
  });

  it("round-trips a flag and an edit through review.json, so a reopened call keeps them", async () => {
    await patch({ sessionId: "s1", key: "100:me", flagged: true });
    const after = await patch({ sessionId: "s1", key: "200:them", editedText: "Fixed line" });

    expect(after).toEqual({
      version: 1,
      flagged: { "100:me": true },
      edits: { "200:them": "Fixed line" },
    });
    expect(await get("s1")).toEqual(after);
    const onDisk = JSON.parse(await readFile(join(sessionsRoot, "s1", "review.json"), "utf8"));
    expect(onDisk).toEqual(after);
  });

  it("unflags and clears an edit with null, restoring the original", async () => {
    await patch({ sessionId: "s1", key: "100:me", flagged: true, editedText: "x" });
    const after = await patch({ sessionId: "s1", key: "100:me", flagged: false, editedText: null });
    expect(after).toEqual(emptySessionReview());
  });

  it("leaves no temp files behind after a write (atomic rename)", async () => {
    await patch({ sessionId: "s1", key: "100:me", flagged: true });
    expect(await readdir(join(sessionsRoot, "s1"))).toEqual(["review.json"]);
  });

  it("does not lose a flag when two patches race on the same call", async () => {
    await Promise.all([
      patch({ sessionId: "s1", key: "1:me", flagged: true }),
      patch({ sessionId: "s1", key: "2:them", flagged: true }),
    ]);
    expect((await get("s1")).flagged).toEqual({ "1:me": true, "2:them": true });
  });

  it("refuses an id that is not a single path segment, so nothing is written outside sessions/", async () => {
    await expect(get("../etc")).rejects.toThrow(/valid session id/);
    await expect(patch({ sessionId: "../x", key: "1:me", flagged: true })).rejects.toThrow(
      /valid session id/,
    );
  });

  it("refuses a patch for a call that does not exist, instead of creating its folder", async () => {
    await expect(patch({ sessionId: "missing", key: "1:me", flagged: true })).rejects.toThrow(
      /no stored session/,
    );
  });

  it("refuses a malformed patch", async () => {
    await expect(patch({ sessionId: "s1", key: "", flagged: true })).rejects.toThrow();
    await expect(patch({ sessionId: "s1", key: "1:me", flagged: "yes" })).rejects.toThrow();
    await expect(patch({ sessionId: "s1", key: "1:me", editedText: 3 })).rejects.toThrow();
    await expect(patch({ sessionId: "s1", key: "1:me" })).rejects.toThrow();
  });

  it("reads a corrupt review.json as empty instead of breaking the call page", async () => {
    await writeFile(join(sessionsRoot, "s1", "review.json"), "{not json");
    expect(await get("s1")).toEqual(emptySessionReview());
  });
});
