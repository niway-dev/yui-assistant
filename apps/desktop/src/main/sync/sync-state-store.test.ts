import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SyncStateStore } from "./sync-state-store";

let base: string;
let path: string;
let store: SyncStateStore;

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "yui-sync-state-"));
  path = join(base, "sync-state.json");
  store = new SyncStateStore(path);
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

describe("SyncStateStore", () => {
  it("is off by default when missing, and fails closed on a corrupt file", async () => {
    expect(store.read()).toMatchObject({
      enabled: false,
      userId: null,
      cursor: 0,
      tracked: {},
      conflicts: [],
    });
    await writeFile(path, "{not json", "utf8");
    expect(() => store.read()).toThrow();
    expect(() =>
      store.update((state) => {
        state.enabled = true;
      }),
    ).toThrow();
    expect(await readFile(path, "utf8")).toBe("{not json");
  });

  it("isolates account A's state from account B on the same Mac", () => {
    const first = store.bind("user-a", "https://askyui.app");
    expect(first.state.userId).toBe("user-a");
    expect(first.state.enabled).toBe(false);
    store.setEnabled(true);
    store.update((state) => {
      state.cursor = 12;
      state.tracked["profile:interview"] = {
        docId: "profile:interview",
        kind: "profile",
        path: "profiles/interview/profile.md",
        contentHash: "h1",
        serverSeq: 12,
      };
      state.excludedProfiles = ["secret"];
      state.conflicts = [
        {
          id: "c1",
          docId: "profile:interview",
          kind: "profile",
          path: "profiles/interview/profile.md",
          conflictFile: "conflict.md",
          createdAt: 1,
          remoteContentHash: "h2",
          remotePath: "profiles/interview/profile.md",
          remoteKind: "profile",
          remoteDeleted: false,
          localPreview: "a",
          remotePreview: "b",
        },
      ];
    });
    store.recordDeletedSeedSlug("meeting");

    const switched = store.bind("user-b", "https://askyui.app");
    expect(switched.changed).toBe(true);
    expect(switched.state).toMatchObject({
      userId: "user-b",
      deploymentOrigin: "https://askyui.app",
      enabled: false,
      cursor: 0,
      tracked: {},
      conflicts: [],
      excludedProfiles: [],
      // Local seed deletion is a Mac preference, not account data.
      deletedSeedSlugs: ["meeting"],
    });
  });

  it("also resets when the deployment origin changes for the same user", () => {
    store.bind("user-a", "https://askyui.app");
    store.setEnabled(true);
    store.update((state) => {
      state.cursor = 4;
    });
    const switched = store.bind("user-a", "http://localhost:3001");
    expect(switched.changed).toBe(true);
    expect(switched.state.enabled).toBe(false);
    expect(switched.state.cursor).toBe(0);
  });

  it("keeps one device id and removes tracked docs on exclusion", () => {
    store.bind("user-a", "https://askyui.app");
    let n = 0;
    const id = store.ensureDeviceId(() => `device-${++n}`);
    expect(store.ensureDeviceId(() => `device-${++n}`)).toBe(id);
    store.update((state) => {
      state.tracked["profile:secret"] = {
        docId: "profile:secret",
        kind: "profile",
        path: "profiles/secret/profile.md",
        contentHash: "h",
        serverSeq: 1,
      };
      state.tracked["note:other:n.md"] = {
        docId: "note:other:n.md",
        kind: "note",
        path: "profiles/other/context/n.md",
        contentHash: "o",
        serverSeq: 2,
      };
    });
    store.addExclusion("profile", "secret");
    const state = store.read();
    expect(state.excludedProfiles).toEqual(["secret"]);
    expect(Object.keys(state.tracked)).toEqual(["note:other:n.md"]);
  });
});
