import { readFile, readdir } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const DESKTOP_SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * ADR-0090: a script is never sent to the model. The seam that guarantees it
 * is the import graph: only the scripts IPC handler (and the composition root
 * that registers it) may load the scripts store, so no Ask, recap, digest,
 * payload or context-preparation module can read one.
 */
describe("scripts never reach the model (ADR-0090)", () => {
  it("only the scripts IPC handler imports the scripts store", async () => {
    const importers: string[] = [];
    for (const name of await readdir(DESKTOP_SRC, { recursive: true })) {
      if (!/\.(ts|tsx)$/u.test(name) || /\.test\.(ts|tsx)$/u.test(name)) continue;
      const source = await readFile(join(DESKTOP_SRC, name), "utf8");
      if (/from\s+["']@invisible-assistant\/overlay-core\/scripts["']/u.test(source)) {
        importers.push(relative(DESKTOP_SRC, join(DESKTOP_SRC, name)));
      }
    }
    expect(importers.sort()).toEqual(
      [
        join("main", "ipc", "scripts.ipc.ts"),
        join("main", "sync", "scripts-sync-adapter.ts"),
      ].sort(),
    );
  });

  it("the main process reaches scripts only by registering the handler", async () => {
    const importers: string[] = [];
    for (const name of await readdir(join(DESKTOP_SRC, "main"), { recursive: true })) {
      if (!name.endsWith(".ts") || name.endsWith(".test.ts")) continue;
      const source = await readFile(join(DESKTOP_SRC, "main", name), "utf8");
      if (/from\s+["'][^"']*scripts\.ipc["']/u.test(source)) importers.push(name);
    }
    expect(importers).toEqual(["index.ts"]);
  });
});
