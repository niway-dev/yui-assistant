/**
 * Fails on a cursor declaration that could win over `base.css`'s capture-hidden
 * rule. While hidden from screen share the OS cursor must stay the arrow over
 * every Yui window — the share captures the cursor, not the window (issue #279,
 * ADR-0080). `base.css` forces `cursor: default !important` under
 * `html[data-capture-hidden]`; the only way to defeat it is another important
 * cursor, in CSS or through `style.setProperty(..., "important")`, so that is
 * what this forbids. Plain `cursor: pointer` and friends are fine: they are the
 * visible-mode affordances and lose to the base rule while hidden.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const RENDERER = join(ROOT, "apps/desktop/src/renderer");
const BASE_CSS = join(RENDERER, "src/assets/base.css");

const IMPORTANT_CURSOR_CSS = /cursor\s*:[^;{}]*!\s*important/g;
const IMPORTANT_CURSOR_JS = /setProperty\(\s*["'`]cursor["'`][^)]*["'`]important["'`]/g;

export function findImportantCursors(fileName: string, source: string): string[] {
  const hits: string[] = [];
  for (const pattern of [IMPORTANT_CURSOR_CSS, IMPORTANT_CURSOR_JS]) {
    for (const match of source.matchAll(pattern)) {
      const line = source.slice(0, match.index).split("\n").length;
      hits.push(`${fileName}:${line}: ${match[0].replace(/\s+/g, " ")}`);
    }
  }
  return hits;
}

function* sourceFiles(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* sourceFiles(path);
    else if (/\.(css|tsx?)$/.test(path) && !/\.(test|spec)\.tsx?$/.test(path) && path !== BASE_CSS)
      yield path;
  }
}

if (import.meta.main) {
  const hits = [...sourceFiles(RENDERER)].flatMap((path) =>
    findImportantCursors(relative(ROOT, path), readFileSync(path, "utf8")),
  );
  if (hits.length > 0) {
    console.error(hits.join("\n"));
    console.error(
      "\nAn important cursor would win over base.css's capture-hidden rule, so the OS cursor " +
        "could change over Yui while it is hidden from a screen share. Drop the !important: a " +
        "plain `cursor:` is the visible-mode affordance and is overridden while hidden. See " +
        "CLAUDE.md (No OS-native popups in the renderer) and ADR-0080.",
    );
    process.exit(1);
  }
}
