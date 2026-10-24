import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(import.meta.dirname, "base.css"), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

/** The declarations of every rule whose selector list contains `selector`, joined. */
function blockFor(selector: string): string {
  const blocks = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter(([, selectors]) =>
      (selectors ?? "").split(",").some((part) => part.trim().replace(/\s+/g, " ") === selector),
    )
    .map(([, , body]) => body ?? "");
  if (blocks.length === 0) throw new Error(`base.css has no rule for ${selector}`);
  return blocks.join("\n");
}

/**
 * Issue #279: the share captures the OS cursor, not the window, so while hidden
 * every cursor must be the default. CSS cannot be rendered in jsdom, so this
 * pins the rules a refactor could silently drop.
 */
describe("base.css capture-hidden rules", () => {
  it("forces the default cursor on every element and pseudo-element", () => {
    for (const selector of [
      "html[data-capture-hidden] *",
      "html[data-capture-hidden] *::before",
      "html[data-capture-hidden] *::after",
    ]) {
      expect(blockFor(selector)).toMatch(/cursor:\s*default\s*!important/);
    }
  });

  it("overrides the user-agent I-beam on inputs, textareas and editable content", () => {
    for (const selector of [
      "html[data-capture-hidden] input",
      "html[data-capture-hidden] textarea",
      "html[data-capture-hidden] [contenteditable]",
    ]) {
      expect(blockFor(selector)).toMatch(/cursor:\s*default\s*!important/);
    }
  });

  it("removes the textarea resize grip and image drag", () => {
    expect(blockFor("html[data-capture-hidden] textarea")).toMatch(/resize:\s*none\s*!important/);
    expect(blockFor("html[data-capture-hidden] svg")).toMatch(/-webkit-user-drag:\s*none/);
  });

  it("leaves typing and selection in inputs working", () => {
    expect(blockFor("textarea")).toMatch(/user-select:\s*text/);
  });
});
