import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ipcMain } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS, type ScriptDto, type ScriptOperationResult } from "@shared/types";
import { registerScriptsIpc } from "./scripts.ipc";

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

let base: string;
let scriptsRoot: string;
let broadcasts: string[];

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "overlay-scripts-ipc-"));
  scriptsRoot = join(base, "scripts");
  vi.mocked(ipcMain.handle).mockClear();
  broadcasts = [];
  registerScriptsIpc({ scriptsRoot, broadcast: (channel) => broadcasts.push(channel) });
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

const save = (input: unknown) =>
  invoke<ScriptOperationResult<ScriptDto>>(IPC_CHANNELS.scriptsSave, input);

async function created(title: string, content: string): Promise<ScriptDto> {
  const result = await save({ filename: null, title, content, expectedRevision: null });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

describe("scripts:save", () => {
  it("creates a script, announces it, and lists it first", async () => {
    const intro = await created("Intro", "# Hi");
    expect(intro).toMatchObject({ filename: "Intro.md", title: "Intro", content: "# Hi" });
    expect(broadcasts).toEqual([IPC_CHANNELS.scriptsChanged]);

    await created("Outro", "bye");
    const list = await invoke<ScriptDto[]>(IPC_CHANNELS.scriptsList);
    expect(list.map((script) => script.title)).toEqual(["Outro", "Intro"]);
  });

  it("suffixes a taken title instead of failing", async () => {
    await created("Intro", "a");
    expect((await created("Intro", "b")).filename).toBe("Intro (2).md");
  });

  it("edits and renames with the revision it read", async () => {
    const intro = await created("Intro", "a");
    const result = await save({
      filename: intro.filename,
      title: "Opening",
      content: "b",
      expectedRevision: intro.revision,
    });
    expect(result).toMatchObject({ ok: true, value: { filename: "Opening.md", content: "b" } });
    expect(await invoke(IPC_CHANNELS.scriptsGet, "Intro.md")).toBeNull();
  });

  it("returns a revision conflict with the file's current text instead of overwriting", async () => {
    const intro = await created("Intro", "a");
    await writeFile(join(scriptsRoot, "Intro.md"), "by hand", "utf8");
    broadcasts = [];
    const result = await save({
      filename: intro.filename,
      title: "Intro",
      content: "mine",
      expectedRevision: intro.revision,
    });
    expect(result).toMatchObject({
      ok: false,
      error: { kind: "revision-conflict" },
      current: { content: "by hand" },
    });
    expect(broadcasts).toEqual([]);
  });

  it("returns not-found when editing a script that is gone", async () => {
    const result = await save({
      filename: "Gone.md",
      title: "Gone",
      content: "",
      expectedRevision: "r",
    });
    expect(result).toMatchObject({ ok: false, error: { kind: "not-found" } });
  });

  it("returns invalid for a title with nothing usable", async () => {
    const result = await save({
      filename: null,
      title: "...",
      content: "x",
      expectedRevision: null,
    });
    expect(result).toMatchObject({ ok: false, error: { kind: "invalid" } });
  });

  it("rejects malformed input before touching disk", async () => {
    await expect(save(null)).rejects.toThrow(/object/);
    await expect(
      save({ filename: null, title: 1, content: "", expectedRevision: null }),
    ).rejects.toThrow(/title/);
    await expect(
      save({ filename: "../escape.md", title: "x", content: "", expectedRevision: "r" }),
    ).rejects.toThrow(/filename/);
    await expect(
      save({ filename: null, title: "x", content: "", expectedRevision: 3 }),
    ).rejects.toThrow(/expectedRevision/);
  });
});

describe("scripts:get, scripts:delete, scripts:mark-used", () => {
  it("validates every filename", async () => {
    for (const bad of ["../x.md", "a/b.md", ".recent.json", "x.txt", 42, null]) {
      await expect(invoke(IPC_CHANNELS.scriptsGet, bad)).rejects.toThrow(/filename/);
      await expect(invoke(IPC_CHANNELS.scriptsMarkUsed, bad)).rejects.toThrow(/filename/);
      await expect(
        invoke(IPC_CHANNELS.scriptsDelete, { filename: bad, confirmed: true }),
      ).rejects.toThrow(/filename/);
    }
  });

  it("deletes only with confirmation, and announces it", async () => {
    await created("Intro", "a");
    broadcasts = [];
    expect(
      await invoke(IPC_CHANNELS.scriptsDelete, { filename: "Intro.md", confirmed: false }),
    ).toMatchObject({ ok: false, error: { kind: "invalid" } });
    expect(await readdir(scriptsRoot)).toContain("Intro.md");

    expect(
      await invoke(IPC_CHANNELS.scriptsDelete, { filename: "Intro.md", confirmed: true }),
    ).toEqual({ ok: true, value: undefined });
    expect(await readdir(scriptsRoot)).not.toContain("Intro.md");
    expect(broadcasts).toEqual([IPC_CHANNELS.scriptsChanged]);
  });

  it("marking a script used moves it to the top and announces it", async () => {
    // A clock that always moves forward, so "B" can only reach the top by being
    // marked: on a tie the list sorts by title and "A" would come first.
    let clock = 1_000;
    const now = vi.spyOn(Date, "now").mockImplementation(() => (clock += 1_000));
    try {
      await created("B", "b");
      await created("A", "a");
      broadcasts = [];
      await invoke(IPC_CHANNELS.scriptsMarkUsed, "B.md");
      const list = await invoke<ScriptDto[]>(IPC_CHANNELS.scriptsList);
      expect(list.map((script) => script.title)).toEqual(["B", "A"]);
      expect(broadcasts).toEqual([IPC_CHANNELS.scriptsChanged]);
    } finally {
      now.mockRestore();
    }
  });

  it("ignores marking a script deleted a moment ago", async () => {
    await expect(invoke(IPC_CHANNELS.scriptsMarkUsed, "Gone.md")).resolves.toBeUndefined();
    expect(broadcasts).toEqual([]);
  });
});
