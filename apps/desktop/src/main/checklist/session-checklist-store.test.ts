import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readChecklist, writeChecklist } from "@invisible-assistant/overlay-core/profile";
import { createSession, sessionDir } from "@invisible-assistant/overlay-core/session-store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CHECKLIST_MAX_ITEMS, CHECKLIST_TEXT_MAX_LENGTH } from "@shared/types";
import {
  SESSION_CHECKLIST_FILENAME,
  SessionChecklistStore,
  sanitizeChecklistFile,
} from "./session-checklist-store";

let root: string;
let sessionsRoot: string;
let profilesRoot: string;
let store: SessionChecklistStore;
let sessionId: string;

async function newSession(profileSlug = "acme"): Promise<string> {
  const handle = await createSession(sessionsRoot, { profileSlug });
  return handle.sessionId;
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "session-checklist-"));
  sessionsRoot = join(root, "sessions");
  profilesRoot = join(root, "profiles");
  await mkdir(profilesRoot, { recursive: true });
  await writeChecklist(
    profilesRoot,
    "acme",
    [
      { id: "ignored-1", text: "Ask about budget" },
      { id: "ignored-2", text: "Confirm timeline" },
    ],
    null,
  );
  store = new SessionChecklistStore({ sessionsRoot, profilesRoot });
  sessionId = await newSession();
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("SessionChecklistStore", () => {
  it("seeds the list from the profile's checklist, none of it done", async () => {
    const items = await store.get(sessionId);

    expect(items?.map((item) => [item.text, item.done, item.source])).toEqual([
      ["Ask about budget", false, "profile"],
      ["Confirm timeline", false, "profile"],
    ]);
  });

  it("is null for a session that does not exist", async () => {
    expect(await store.get("2026-01-01T00-00-00-000Z-nope")).toBeNull();
    expect(await store.toggle("2026-01-01T00-00-00-000Z-nope", "x")).toBeNull();
    expect(await store.add("2026-01-01T00-00-00-000Z-nope", "x")).toBeNull();
  });

  it("is an empty list for a profile with no checklist", async () => {
    const other = await newSession("no-such-profile");

    expect(await store.get(other)).toEqual([]);
  });

  it("toggles one item in place without reordering", async () => {
    const before = (await store.get(sessionId))!;
    const after = (await store.toggle(sessionId, before[0]!.id))!;

    expect(after.map((item) => item.id)).toEqual(before.map((item) => item.id));
    expect(after.map((item) => item.done)).toEqual([true, false]);

    const undone = (await store.toggle(sessionId, before[0]!.id))!;
    expect(undone.map((item) => item.done)).toEqual([false, false]);
  });

  it("leaves the list alone for an unknown item id", async () => {
    const before = await store.get(sessionId);

    expect(await store.toggle(sessionId, "p-nope")).toEqual(before);
  });

  it("appends a trimmed reminder at the end with a session id", async () => {
    const items = (await store.add(sessionId, "  Ask for a legal contact  "))!;

    expect(items).toHaveLength(3);
    expect(items[2]).toMatchObject({
      text: "Ask for a legal contact",
      done: false,
      source: "session",
    });
    expect(items[2]!.id).toMatch(/^s-/);
  });

  it("ignores a blank reminder and caps a very long one", async () => {
    expect(await store.add(sessionId, "   \n ")).toHaveLength(2);

    const items = (await store.add(sessionId, "x".repeat(CHECKLIST_TEXT_MAX_LENGTH + 300)))!;
    expect(items[2]!.text).toHaveLength(CHECKLIST_TEXT_MAX_LENGTH);
  });

  it("refuses to grow past the cap", async () => {
    const batch = Array.from({ length: CHECKLIST_MAX_ITEMS + 5 }, (_, i) => `r${i}`);
    for (const text of batch) await store.add(sessionId, text);

    expect(await store.get(sessionId)).toHaveLength(CHECKLIST_MAX_ITEMS);
  });

  it("keeps ids stable across reads and a fresh store, as after an app restart", async () => {
    const first = (await store.get(sessionId))!;
    await store.toggle(sessionId, first[1]!.id);
    await store.add(sessionId, "Extra");

    const restarted = new SessionChecklistStore({ sessionsRoot, profilesRoot });
    const again = (await restarted.get(sessionId))!;

    expect(again.slice(0, 2).map((item) => item.id)).toEqual(first.map((item) => item.id));
    expect(again.map((item) => item.done)).toEqual([false, true, false]);
    expect(again[2]!.text).toBe("Extra");
  });

  it("does not seed twice: a profile edited after the first read does not change the list", async () => {
    await store.get(sessionId);
    await writeChecklist(
      profilesRoot,
      "acme",
      [{ id: "z", text: "Brand new line" }],
      (await readChecklist(profilesRoot, "acme")).revision,
    );

    expect((await store.get(sessionId))!.map((item) => item.text)).toEqual([
      "Ask about budget",
      "Confirm timeline",
    ]);
  });

  it("never writes back to the profile", async () => {
    const before = await readChecklist(profilesRoot, "acme");
    const items = (await store.get(sessionId))!;
    await store.toggle(sessionId, items[0]!.id);
    await store.add(sessionId, "Only for this call");

    const after = await readChecklist(profilesRoot, "acme");
    expect(after.revision).toBe(before.revision);
  });

  it("gives two profile lines with the same text different ids", async () => {
    await writeChecklist(
      profilesRoot,
      "dupes",
      [
        { id: "a", text: "Same" },
        { id: "b", text: "Same" },
      ],
      null,
    );
    const other = await newSession("dupes");

    const ids = (await store.get(other))!.map((item) => item.id);
    expect(new Set(ids).size).toBe(2);
  });

  it("applies concurrent toggles and adds without losing any", async () => {
    const seeded = (await store.get(sessionId))!;
    await Promise.all([
      store.toggle(sessionId, seeded[0]!.id),
      store.toggle(sessionId, seeded[1]!.id),
      store.add(sessionId, "one"),
      store.add(sessionId, "two"),
    ]);

    const items = (await store.get(sessionId))!;
    expect(items.map((item) => item.done)).toEqual([true, true, false, false]);
    expect(items.slice(2).map((item) => item.text)).toEqual(["one", "two"]);
  });

  it("re-seeds from the profile when the file is not JSON", async () => {
    await store.get(sessionId);
    await writeFile(join(sessionDir(sessionsRoot, sessionId), SESSION_CHECKLIST_FILENAME), "{nope");

    const items = (await store.get(sessionId))!;
    expect(items.map((item) => item.text)).toEqual(["Ask about budget", "Confirm timeline"]);
    const onDisk = JSON.parse(
      await readFile(join(sessionDir(sessionsRoot, sessionId), SESSION_CHECKLIST_FILENAME), "utf8"),
    );
    expect(onDisk.items).toHaveLength(2);
  });

  it("keeps the valid items of a partly corrupted file", async () => {
    await store.get(sessionId);
    await writeFile(
      join(sessionDir(sessionsRoot, sessionId), SESSION_CHECKLIST_FILENAME),
      JSON.stringify({
        version: 1,
        items: [
          { id: "p-a", text: "Kept", done: true, source: "profile" },
          { id: "p-a", text: "Duplicate id", done: false, source: "profile" },
          { id: "p-b", text: "   ", done: false, source: "profile" },
          { id: "p-c", text: "Bad done", done: "yes", source: "profile" },
          { id: "p-d", text: "Bad source", done: false, source: "web" },
          "garbage",
          { id: "s-1", text: "Reminder", done: false, source: "session" },
        ],
      }),
    );

    expect((await store.get(sessionId))!.map((item) => item.text)).toEqual(["Kept", "Reminder"]);
  });
});

describe("sanitizeChecklistFile", () => {
  it("rejects anything that is not a version-1 file", () => {
    expect(sanitizeChecklistFile(null)).toBeNull();
    expect(sanitizeChecklistFile([])).toBeNull();
    expect(sanitizeChecklistFile({ version: 2, items: [] })).toBeNull();
    expect(sanitizeChecklistFile({ version: 1, items: "x" })).toBeNull();
  });

  it("accepts an empty list", () => {
    expect(sanitizeChecklistFile({ version: 1, items: [] })).toEqual([]);
  });
});
