import { mkdir, mkdtemp, readFile, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RevisionMismatchError } from "./atomic-file";
import {
  createScript,
  deleteScript,
  isValidScriptFilename,
  listScripts,
  markScriptUsed,
  readScript,
  SCRIPTS_RECENCY_FILENAME,
  scriptTitleToBase,
  ScriptNotFoundError,
  updateScript,
} from "./scripts";

let root: string;

beforeEach(async () => {
  root = join(await mkdtemp(join(tmpdir(), "overlay-core-scripts-")), "scripts");
});

afterEach(async () => {
  await rm(join(root, ".."), { recursive: true, force: true });
});

describe("scriptTitleToBase", () => {
  it("keeps a plain title, spaces and unicode included", () => {
    expect(scriptTitleToBase("Guion vídeo 1")).toBe("Guion vídeo 1");
  });

  it("replaces characters a filename cannot hold and trims leading dots", () => {
    expect(scriptTitleToBase("Script 2026-10-29 14:05")).toBe("Script 2026-10-29 14-05");
    expect(scriptTitleToBase("../../etc/passwd")).toBe("-..-etc-passwd");
    expect(scriptTitleToBase("  .hidden  ")).toBe("hidden");
  });

  it("drops a typed .md suffix, so the file is not called x.md.md", () => {
    expect(scriptTitleToBase("Intro.md")).toBe("Intro");
  });

  it("returns an empty base for a title with nothing usable", () => {
    expect(scriptTitleToBase("   ")).toBe("");
    expect(scriptTitleToBase("...")).toBe("");
  });

  it("caps the length", () => {
    expect(scriptTitleToBase("a".repeat(300)).length).toBe(100);
  });
});

describe("isValidScriptFilename", () => {
  it("accepts one .md path segment and rejects anything that could leave the folder", () => {
    expect(isValidScriptFilename("Intro.md")).toBe(true);
    expect(isValidScriptFilename("../x.md")).toBe(false);
    expect(isValidScriptFilename("a/b.md")).toBe(false);
    expect(isValidScriptFilename(".recent.md")).toBe(false);
    expect(isValidScriptFilename("x.txt")).toBe(false);
    expect(isValidScriptFilename(SCRIPTS_RECENCY_FILENAME)).toBe(false);
  });
});

describe("create", () => {
  it("writes <title>.md and returns it with its revision", async () => {
    const script = await createScript(root, { title: "Intro", content: "# Hi", now: 10 });
    expect(script).toMatchObject({
      filename: "Intro.md",
      title: "Intro",
      content: "# Hi",
      lastUsedAt: 10,
    });
    expect(await readFile(join(root, "Intro.md"), "utf8")).toBe("# Hi");
    expect(await readScript(root, "Intro.md")).toEqual(script);
  });

  it("appends (2), (3)… instead of overwriting a taken name", async () => {
    await createScript(root, { title: "Intro", content: "one" });
    const second = await createScript(root, { title: "Intro", content: "two" });
    const third = await createScript(root, { title: "intro", content: "three" });
    expect(second.filename).toBe("Intro (2).md");
    // Compared without case: on macOS "intro.md" and "Intro.md" are one file.
    expect(third.filename).toBe("intro (3).md");
    expect(await readFile(join(root, "Intro.md"), "utf8")).toBe("one");
  });

  it("rejects a title with nothing usable", async () => {
    await expect(createScript(root, { title: " ", content: "x" })).rejects.toThrow(/title/);
  });
});

describe("update", () => {
  it("rewrites the content in place when the title is unchanged", async () => {
    const created = await createScript(root, { title: "Intro", content: "old", now: 1 });
    const updated = await updateScript(root, {
      filename: "Intro.md",
      title: "Intro",
      content: "new",
      expectedRevision: created.revision,
      now: 2,
    });
    expect(updated).toMatchObject({ filename: "Intro.md", content: "new", lastUsedAt: 2 });
    expect(await readFile(join(root, "Intro.md"), "utf8")).toBe("new");
  });

  it("renames through the title and moves its recency with it", async () => {
    const created = await createScript(root, { title: "Intro", content: "x", now: 1 });
    const renamed = await updateScript(root, {
      filename: "Intro.md",
      title: "Opening",
      content: "x",
      expectedRevision: created.revision,
      now: 5,
    });
    expect(renamed).toMatchObject({ filename: "Opening.md", lastUsedAt: 5 });
    expect((await readdir(root)).filter((name) => name.endsWith(".md"))).toEqual(["Opening.md"]);
    const index = JSON.parse(await readFile(join(root, SCRIPTS_RECENCY_FILENAME), "utf8"));
    expect(index.lastUsedAt).toEqual({ "Opening.md": 5 });
  });

  it("suffixes a rename onto a taken name instead of overwriting it", async () => {
    await createScript(root, { title: "Outro", content: "keep me" });
    const intro = await createScript(root, { title: "Intro", content: "x" });
    const renamed = await updateScript(root, {
      filename: "Intro.md",
      title: "Outro",
      content: "x",
      expectedRevision: intro.revision,
    });
    expect(renamed.filename).toBe("Outro (2).md");
    expect(await readFile(join(root, "Outro.md"), "utf8")).toBe("keep me");
  });

  it("allows a case-only rename without a suffix", async () => {
    const intro = await createScript(root, { title: "intro", content: "x" });
    const renamed = await updateScript(root, {
      filename: "intro.md",
      title: "Intro",
      content: "x",
      expectedRevision: intro.revision,
    });
    expect(renamed.filename).toBe("Intro.md");
  });

  it("refuses a stale revision and leaves the file alone", async () => {
    await createScript(root, { title: "Intro", content: "x" });
    await writeFile(join(root, "Intro.md"), "edited by hand", "utf8");
    await expect(
      updateScript(root, {
        filename: "Intro.md",
        title: "Renamed",
        content: "mine",
        expectedRevision: "stale",
      }),
    ).rejects.toBeInstanceOf(RevisionMismatchError);
    expect(await readFile(join(root, "Intro.md"), "utf8")).toBe("edited by hand");
  });

  it("reports a script that is gone", async () => {
    await expect(
      updateScript(root, {
        filename: "Gone.md",
        title: "Gone",
        content: "",
        expectedRevision: "r",
      }),
    ).rejects.toBeInstanceOf(ScriptNotFoundError);
  });
});

describe("delete", () => {
  it("needs confirmation, removes the file and its recency", async () => {
    await createScript(root, { title: "Intro", content: "x", now: 1 });
    await expect(deleteScript(root, "Intro.md", { confirmed: false })).rejects.toThrow(
      /confirmation/,
    );
    await deleteScript(root, "Intro.md", { confirmed: true });
    expect(await listScripts(root)).toEqual([]);
    const index = JSON.parse(await readFile(join(root, SCRIPTS_RECENCY_FILENAME), "utf8"));
    expect(index.lastUsedAt).toEqual({});
  });
});

describe("invalid filenames", () => {
  it("never reaches the disk for a path that escapes the folder", async () => {
    await expect(readScript(root, "../secret.md")).rejects.toThrow(/filename/);
    await expect(markScriptUsed(root, "../secret.md")).rejects.toThrow(/filename/);
    await expect(deleteScript(root, "../secret.md", { confirmed: true })).rejects.toThrow(
      /filename/,
    );
    await expect(
      updateScript(root, { filename: "a/b.md", title: "x", content: "", expectedRevision: null }),
    ).rejects.toThrow(/filename/);
  });
});

describe("list and recency", () => {
  it("is empty when the folder does not exist", async () => {
    expect(await listScripts(root)).toEqual([]);
  });

  it("lists the most recently used first, and marking one used moves it to the top", async () => {
    await createScript(root, { title: "A", content: "a", now: 1 });
    await createScript(root, { title: "B", content: "b", now: 2 });
    await createScript(root, { title: "C", content: "c", now: 3 });
    expect((await listScripts(root)).map((s) => s.title)).toEqual(["C", "B", "A"]);

    await markScriptUsed(root, "A.md", 4);
    expect((await listScripts(root)).map((s) => s.title)).toEqual(["A", "C", "B"]);
  });

  it("falls back to the file's mtime for a script dropped in by hand", async () => {
    await createScript(root, { title: "Known", content: "k", now: 5_000 });
    await mkdir(root, { recursive: true });
    await writeFile(join(root, "Dropped.md"), "d", "utf8");
    await utimes(join(root, "Dropped.md"), 9, 9); // seconds → 9000 ms
    const scripts = await listScripts(root);
    expect(scripts.map((s) => [s.title, s.lastUsedAt])).toEqual([
      ["Dropped", 9000],
      ["Known", 5000],
    ]);
  });

  it("ignores the recency index, hidden files and non-markdown files", async () => {
    await createScript(root, { title: "Only", content: "x" });
    await writeFile(join(root, "notes.txt"), "x", "utf8");
    await writeFile(join(root, ".hidden.md"), "x", "utf8");
    expect((await listScripts(root)).map((s) => s.filename)).toEqual(["Only.md"]);
  });

  it("survives a corrupt recency index", async () => {
    await createScript(root, { title: "A", content: "a", now: 1 });
    await writeFile(join(root, SCRIPTS_RECENCY_FILENAME), "{not json", "utf8");
    expect((await listScripts(root)).map((s) => s.title)).toEqual(["A"]);
    await markScriptUsed(root, "A.md", 7);
    expect((await listScripts(root))[0]?.lastUsedAt).toBe(7);
  });

  it("refuses to mark a script that does not exist", async () => {
    await expect(markScriptUsed(root, "Nope.md")).rejects.toBeInstanceOf(ScriptNotFoundError);
  });

  it("keeps every concurrent write when several land at once", async () => {
    await Promise.all(
      ["A", "B", "C", "D"].map((title, i) =>
        createScript(root, { title, content: title, now: i + 1 }),
      ),
    );
    const index = JSON.parse(await readFile(join(root, SCRIPTS_RECENCY_FILENAME), "utf8"));
    expect(Object.keys(index.lastUsedAt).sort()).toEqual(["A.md", "B.md", "C.md", "D.md"]);
  });
});

describe("scripts never reach the model (ADR-0090)", () => {
  it("no module in this package imports the scripts store besides its own tests", async () => {
    const srcDir = dirname(fileURLToPath(import.meta.url));
    const importers: string[] = [];
    for (const name of await readdir(srcDir, { recursive: true })) {
      if (!name.endsWith(".ts") || name.endsWith(".test.ts") || name === "scripts.ts") continue;
      const source = await readFile(join(srcDir, name), "utf8");
      if (/from\s+["'][^"']*\/scripts["']/u.test(source)) importers.push(name);
    }
    // Prompts, payloads, recaps, digests and the notes tool all live here; none may read scripts.
    expect(importers).toEqual([]);
  });
});
