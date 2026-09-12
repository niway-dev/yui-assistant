import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * "The renderer never composes or displays a prompt": Defect 2's fix moved
 * the no-text-ask instruction to being the *provider's* input only —
 * `ask-session.ts` records what was actually asked (`request.question`,
 * `null` for a no-text ask) on the durable event, not the instruction it
 * substitutes for the provider (now `ASSIST_ME_INSTRUCTION`, one of the
 * shared prompt constants in `@invisible-assistant/overlay-core/core-instructions`).
 * The Answers tab used to duplicate that instruction's exact text just to
 * detect and hide it (a drift risk its own implementer flagged); after the
 * fix, nothing under `src/renderer` needs that text at all, because
 * `question: null` already says everything a renderer needs to know.
 *
 * This test never imports `core-instructions.ts` — `tsconfig.web.json`
 * never includes `src/main`, and while `core-instructions.ts` is a pure
 * package module rather than a main-only one, this test still avoids the
 * import so it keeps working the same way regardless of which side of the
 * boundary the constant ends up living on — so it reads the instruction's
 * *raw source text* off disk and extracts the literal instead, then greps
 * every renderer file for it. That keeps the instruction's exact wording
 * out of `src/renderer` entirely: it exists only as a derived value in this
 * one package source file, at test time.
 */

const CONSTANT_NAME = "ASSIST_ME_INSTRUCTION";
const ASK_SESSION_PATH = resolve(
  import.meta.dirname,
  "../../../../../../packages/overlay-core/src/core-instructions.ts",
);
const RENDERER_ROOT = resolve(import.meta.dirname, "..");
const TEXT_FILE_EXTENSIONS = new Set([".ts", ".tsx", ".css", ".html", ".json", ".md"]);

/**
 * Pulls the instruction's literal value out of `core-instructions.ts`'s own
 * source — its declaration is a single template literal, so this matches
 * the whole `` `...` `` span between the `=` and the terminating `;` rather
 * than stopping at the first semicolon, which the instruction's own prose
 * can contain (e.g. "... answered yet; the last three ...").
 */
function extractInstructionText(source: string): string {
  const pattern = new RegExp(`${CONSTANT_NAME}\\s*=\\s*\`([\\s\\S]*?)\`;`);
  const match = pattern.exec(source);
  if (!match?.[1]) {
    throw new Error(`${CONSTANT_NAME} not found in core-instructions.ts — has it been renamed?`);
  }
  return match[1];
}

function collectFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    const stats = statSync(fullPath);
    if (stats.isDirectory()) {
      files.push(...collectFiles(fullPath));
    } else if (TEXT_FILE_EXTENSIONS.has(entry.slice(entry.lastIndexOf(".")))) {
      files.push(fullPath);
    }
  }
  return files;
}

describe("the composed ask-about-the-call prompt never reaches the renderer", () => {
  it(`${CONSTANT_NAME}'s text appears nowhere under src/renderer`, () => {
    const instructionText = extractInstructionText(readFileSync(ASK_SESSION_PATH, "utf8"));
    expect(instructionText.length).toBeGreaterThan(0);

    const offenders = collectFiles(RENDERER_ROOT).filter((file) =>
      readFileSync(file, "utf8").includes(instructionText),
    );

    expect(offenders).toEqual([]);
  });
});
