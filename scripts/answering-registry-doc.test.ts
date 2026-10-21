import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  ANSWER_MODEL_INFO,
  ANSWER_TIER_INFO,
  ANSWER_VENDOR_INFO,
  REQUEST_KINDS,
} from "../packages/domain/src/answering/index.ts";
import { applyGenerated, renderAnsweringRegistry } from "./answering-registry-doc";

const SCRIPT = resolve(import.meta.dir, "answering-registry-doc.ts");
const START = "<!-- generated:answering-registry -->";
const END = "<!-- /generated -->";

describe("answering-registry-doc", () => {
  test("renders every tier, vendor and model from the registry", () => {
    const out = renderAnsweringRegistry();
    for (const id of [
      ...Object.keys(ANSWER_TIER_INFO),
      ...Object.keys(ANSWER_VENDOR_INFO),
      ...Object.keys(ANSWER_MODEL_INFO),
      ...Object.values(REQUEST_KINDS),
    ]) {
      expect(out).toContain(`\`${id}\``);
    }
    expect(out.endsWith("\n")).toBe(true);
    expect(renderAnsweringRegistry()).toBe(out);
  });

  test("applyGenerated replaces only the block between the markers", () => {
    const existing = `before\n${START}\nold\n${END}\nafter\n`;
    expect(applyGenerated(existing, "new\n")).toBe(`before\n${START}\n\nnew\n\n${END}\nafter\n`);
    expect(() => applyGenerated("no markers", "x\n")).toThrow();
  });

  test("--check exits 1 and prints a diff when the file is stale", () => {
    const dir = mkdtempSync(join(tmpdir(), "answering-doc-"));
    const file = join(dir, "page.md");
    writeFileSync(file, `intro\n${START}\nstale block\n${END}\n`);
    const run = (...args: string[]) =>
      Bun.spawnSync(["bun", SCRIPT, "--file", file, ...args], { stdout: "pipe", stderr: "pipe" });

    const stale = run("--check");
    expect(stale.exitCode).toBe(1);
    expect(stale.stdout.toString()).toContain("-stale block");

    expect(run().exitCode).toBe(0);
    expect(readFileSync(file, "utf8")).toContain("intro");
    expect(run("--check").exitCode).toBe(0);

    writeFileSync(file, "no markers here\n");
    expect(run("--check").exitCode).toBe(2);
  });
});
