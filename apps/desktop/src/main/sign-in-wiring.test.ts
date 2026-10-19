import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Source-level guards for the sign-in wiring (general-knowledge `auth/desktop-browser-sign-in.md`).
 * They exist because the mistakes they catch are silent at runtime: a second single-instance lock
 * or the plugin's own setup breaks `second-instance` handling only when a link arrives.
 */
const MAIN = import.meta.dirname;
const PRELOAD = join(MAIN, "../preload");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

/** Code only: comments may mention these names while explaining why they are not called. */
function code(file: string): string {
  return readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const index = readFileSync(join(MAIN, "index.ts"), "utf8");

describe("the one single-instance lock", () => {
  it("is taken exactly once in main", () => {
    const takers = sources(MAIN).filter((file) =>
      /requestSingleInstanceLock\s*\(/.test(code(file)),
    );
    expect(takers).toEqual([join(MAIN, "index.ts")]);
    expect(code(join(MAIN, "index.ts")).match(/requestSingleInstanceLock\s*\(/g)).toHaveLength(1);
  });

  it("feeds a launch's arguments to the deep-link router before any window logic", () => {
    const handler = index.match(/app\.on\("second-instance",[\s\S]*?\n {2}\}\);/)?.[0] ?? "";
    expect(handler).toContain("deepLinks.receiveArgv(argv)");
    expect(handler.indexOf("deepLinks.receiveArgv(argv)")).toBeLessThan(
      handler.indexOf("activateApp"),
    );
  });
});

describe("the plugin's own main and renderer setup", () => {
  it("is never called: the app keeps its own lock, router and typed IPC", () => {
    for (const file of [...sources(MAIN), ...sources(PRELOAD)]) {
      const text = code(file);
      expect(text, file).not.toMatch(/\bsetupMain\s*\(/);
      expect(text, file).not.toMatch(/\bsetupRenderer\s*\(/);
      expect(text, file).not.toMatch(/@better-auth\/electron\/preload/);
    }
  });
});

describe("the yui:// scheme", () => {
  it("is registered as the default protocol client only in a packaged build", () => {
    const calls = index.match(/setAsDefaultProtocolClient\(/g) ?? [];
    expect(calls).toHaveLength(1);
    expect(index).toMatch(/if \(app\.isPackaged\) app\.setAsDefaultProtocolClient\("yui"\)/);
  });

  it("receives macOS open-url links before the app is ready, and stops the OS default", () => {
    const handler = index.match(/app\.on\("open-url",[\s\S]*?\n\}\);/)?.[0] ?? "";
    expect(handler).toContain("event.preventDefault()");
    expect(handler).toContain("deepLinks.receive(url)");
    expect(index).toContain("deepLinks.receiveArgv(process.argv)");
  });

  it("starts the router only after the account service exists", () => {
    expect(index.indexOf("accountService = account")).toBeGreaterThan(-1);
    expect(index.indexOf("deepLinks.start()")).toBeGreaterThan(
      index.indexOf("accountService = account"),
    );
  });
});
