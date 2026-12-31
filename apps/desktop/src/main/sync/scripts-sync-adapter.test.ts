import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { hashSyncContent } from "@invisible-assistant/overlay-core/sync-protocol";
import { createScriptsSyncAdapter, type ScriptsSyncAdapter } from "./scripts-sync-adapter";

let base: string;
let scriptsRoot: string;
let adapter: ScriptsSyncAdapter;

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "yui-scripts-sync-"));
  scriptsRoot = join(base, "scripts");
  adapter = createScriptsSyncAdapter(scriptsRoot);
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

describe("createScriptsSyncAdapter expected local hash", () => {
  it("writes when the scanned hash still matches and aborts when it changed", async () => {
    await adapter.write("Intro.md", "base", null);
    const expected = hashSyncContent("base");
    await writeFile(join(scriptsRoot, "Intro.md"), "user edit", "utf8");
    await expect(adapter.write("Intro.md", "remote", expected)).rejects.toThrow(/changed/);
    expect(await readFile(join(scriptsRoot, "Intro.md"), "utf8")).toBe("user edit");

    const currentHash = hashSyncContent("user edit");
    await adapter.write("Intro.md", "remote", currentHash);
    expect(await readFile(join(scriptsRoot, "Intro.md"), "utf8")).toBe("remote");

    await writeFile(join(scriptsRoot, "New.md"), "appeared", "utf8");
    await expect(adapter.write("New.md", "remote", null)).rejects.toThrow(/appeared/);
  });

  it("removes only when the scanned hash still matches", async () => {
    await adapter.write("Intro.md", "base", null);
    const expected = hashSyncContent("base");
    await writeFile(join(scriptsRoot, "Intro.md"), "edited", "utf8");
    await expect(adapter.remove("Intro.md", expected)).rejects.toThrow(/changed/);
    expect(existsSync(join(scriptsRoot, "Intro.md"))).toBe(true);

    await adapter.remove("Intro.md", hashSyncContent("edited"));
    expect(existsSync(join(scriptsRoot, "Intro.md"))).toBe(false);
  });

  it("renames only when the source matches and refuses to overwrite a new target", async () => {
    await adapter.write("Intro.md", "base", null);
    const expected = hashSyncContent("base");
    await writeFile(join(scriptsRoot, "Intro.md"), "edited", "utf8");
    await expect(adapter.rename("Intro.md", "Opening.md", "remote", expected)).rejects.toThrow(
      /changed/,
    );
    expect(existsSync(join(scriptsRoot, "Opening.md"))).toBe(false);

    const currentHash = hashSyncContent("edited");
    await writeFile(join(scriptsRoot, "Opening.md"), "other file", "utf8");
    await expect(adapter.rename("Intro.md", "Opening.md", "remote", currentHash)).rejects.toThrow(
      /exists/,
    );
    expect(await readFile(join(scriptsRoot, "Intro.md"), "utf8")).toBe("edited");

    await rm(join(scriptsRoot, "Opening.md"));
    await adapter.rename("Intro.md", "intro.md", "renamed", currentHash);
    const files = await readdir(scriptsRoot);
    expect(files).toContain("intro.md");
    expect(files).not.toContain("Intro.md");
    expect(await readFile(join(scriptsRoot, "intro.md"), "utf8")).toBe("renamed");
  });
});
