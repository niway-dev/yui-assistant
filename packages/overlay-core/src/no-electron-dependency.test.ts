/**
 * Enforces the Phase 5 exit criterion directly: "no electron import, no
 * process.platform read, filesystem root injected." This is not just
 * described in the package README — it is asserted here, against the real
 * source tree, on every test run (including the standalone `bun run test`
 * this package's exit criterion requires).
 */

import { readFile, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SRC_DIR = __dirname;
const PACKAGE_JSON_PATH = join(__dirname, "..", "package.json");

const THIS_FILE = fileURLToPath(import.meta.url);

async function listSourceFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const entryPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listSourceFiles(entryPath)));
    } else if (entry.isFile() && entryPath.endsWith(".ts") && entryPath !== THIS_FILE) {
      files.push(entryPath);
    }
  }
  return files;
}

describe("no Electron dependency (Phase 5 exit criterion)", () => {
  it("package.json declares no dependency on electron, in any dependency field", async () => {
    const raw = await readFile(PACKAGE_JSON_PATH, "utf8");
    const packageJson = JSON.parse(raw) as Record<string, unknown>;
    const dependencyFields = [
      "dependencies",
      "devDependencies",
      "peerDependencies",
      "optionalDependencies",
    ];
    for (const field of dependencyFields) {
      const deps = packageJson[field] as Record<string, string> | undefined;
      expect(Object.keys(deps ?? {})).not.toContain("electron");
    }
  });

  it("no source file imports or requires the electron module", async () => {
    const files = await listSourceFiles(SRC_DIR);
    expect(files.length).toBeGreaterThan(0); // guard against a refactor silently emptying the scan

    const offenders: string[] = [];
    const electronImportPattern =
      /from\s+["']electron["']|require\(\s*["']electron["']\s*\)|import\(\s*["']electron["']\s*\)/;
    for (const file of files) {
      const content = await readFile(file, "utf8");
      if (electronImportPattern.test(content)) {
        offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("no source file reads process.platform", async () => {
    const files = await listSourceFiles(SRC_DIR);
    const offenders: string[] = [];
    for (const file of files) {
      const content = await readFile(file, "utf8");
      if (content.includes("process.platform")) {
        offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("event-log.ts never resolves its own filesystem root (no app.getPath call, no hardcoded path)", async () => {
    const content = await readFile(join(SRC_DIR, "event-log.ts"), "utf8");
    // Matches an actual call, not this file's own doc comment explaining why there isn't one.
    expect(content).not.toMatch(/app\.getPath\(/);
    // The exported writer/reader take filePath as a parameter — this is a
    // structural check that the two entry points are actually parameterised.
    expect(content).toMatch(/createEventLogWriter\(filePath: string\)/);
    expect(content).toMatch(/readEventLog\(filePath: string\)/);
  });
});
