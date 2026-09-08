import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * "The renderer never composes or displays a prompt": Defect 2's fix moved
 * `ASK_ABOUT_THE_CALL_INSTRUCTION` to being the *provider's* input only —
 * `ask-session.ts` records what was actually asked (`request.question`,
 * `null` for a no-text ask) on the durable event, not the instruction it
 * substitutes for the provider. The Answers tab used to duplicate that
 * instruction's exact text just to detect and hide it (a drift risk its own
 * implementer flagged); after the fix, nothing under `src/renderer` needs
 * that text at all, because `question: null` already says everything a
 * renderer needs to know.
 *
 * This test never imports `ask-session.ts` — `tsconfig.web.json` never
 * includes `src/main`, and a renderer file may not cross that boundary even
 * in a test — so it reads the instruction's *raw source text* off disk and
 * extracts the literal instead, then greps every renderer file for it. That
 * keeps the instruction's exact wording out of `src/renderer` entirely: it
 * exists only as a derived value in this one main-side file, at test time.
 */

const CONSTANT_NAME = "ASK_ABOUT_THE_CALL_INSTRUCTION";
const ASK_SESSION_PATH = resolve(import.meta.dirname, "../../../main/ai/ask-session.ts");
const RENDERER_ROOT = resolve(import.meta.dirname, "..");
const TEXT_FILE_EXTENSIONS = new Set([".ts", ".tsx", ".css", ".html", ".json", ".md"]);

/** Pulls the instruction's literal value out of `ask-session.ts`'s own source, by concatenating the string literals in its declaration — mirrors what the `+` operator does at runtime, without ever importing the module. */
function extractInstructionText(source: string): string {
  const declarationStart = source.indexOf(`${CONSTANT_NAME} =`);
  if (declarationStart === -1) {
    throw new Error(`${CONSTANT_NAME} not found in ask-session.ts — has it been renamed?`);
  }
  const statementEnd = source.indexOf(";", declarationStart);
  const statement = source.slice(declarationStart, statementEnd);
  const literals = [...statement.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((match) => match[1] ?? "");
  if (literals.length === 0) {
    throw new Error(`no string literals found in ${CONSTANT_NAME}'s declaration`);
  }
  return literals.join("");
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
