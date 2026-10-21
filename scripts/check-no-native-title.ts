/**
 * Fails on a `title` attribute on a DOM (lowercase) JSX element in the desktop
 * renderer. The OS draws native tooltips as its own popup, outside the
 * window's content protection, so they appear in a screen share while Yui
 * stays hidden (confirmed live 2026-10-21; CLAUDE.md "No OS-native popups in
 * the renderer", ADR-0073). Component props named `title` (`<Card title>`) are
 * fine; wrappers that spread onto a DOM element omit `title` at the type level.
 * An SVG `<title>` child element is the same native tooltip, so it is flagged too.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import ts from "typescript";

const ROOT = resolve(import.meta.dir, "..");
const RENDERER = join(ROOT, "apps/desktop/src/renderer");

export function findNativeTitles(fileName: string, source: string): string[] {
  const file = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const hits: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(file);
      if (tag === "title") {
        const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
        hits.push(`${fileName}:${line + 1}: <title> element (SVG tooltip)`);
      } else if (/^[a-z]/.test(tag)) {
        for (const attr of node.attributes.properties) {
          if (ts.isJsxAttribute(attr) && attr.name.getText(file) === "title") {
            const { line } = file.getLineAndCharacterOfPosition(attr.getStart(file));
            hits.push(`${fileName}:${line + 1}: <${tag} title=...>`);
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return hits;
}

function* sourceFiles(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* sourceFiles(path);
    else if (path.endsWith(".tsx") && !/\.(test|spec)\.tsx$/.test(path)) yield path;
  }
}

if (import.meta.main) {
  const hits = [...sourceFiles(RENDERER)].flatMap((path) =>
    findNativeTitles(relative(ROOT, path), readFileSync(path, "utf8")),
  );
  if (hits.length > 0) {
    console.error(hits.join("\n"));
    console.error(
      "\nNative `title` tooltips (the attribute, or an SVG <title> element) are forbidden in the " +
        "renderer: the OS draws them outside " +
        "content protection, so they leak into screen share. Use aria-label / aria-description, " +
        "or draw the popup in-DOM. See CLAUDE.md (No OS-native popups in the renderer) and ADR-0073.",
    );
    process.exit(1);
  }
}
