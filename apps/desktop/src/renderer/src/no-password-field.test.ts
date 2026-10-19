import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The desktop never shows a password field: sign-in happens in the browser (ADR-0051, ADR-0059).
 * The rendered states are checked in `sign-in-panel.test.tsx`; this guards the account sources (the
 * account screens and the app shell that gates on them), so a field added to a state no test renders
 * still fails. Provider API-key inputs (own-key mode, `features/settings/api-key-row.tsx`) are secrets
 * of another kind and are not account passwords, so they are out of scope.
 */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("the account screens", () => {
  it("have no password input", () => {
    const dirs = ["features/account", "app"].map((dir) => join(import.meta.dirname, dir));
    for (const file of dirs.flatMap(sources)) {
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toMatch(/type=["{']\s*["']?password/i);
      expect(text, file).not.toMatch(/autoComplete=["'](current|new)-password/i);
    }
  });
});
