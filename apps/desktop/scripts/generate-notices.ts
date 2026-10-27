/**
 * Regenerates the npm-dependency part of the third-party notices from the
 * installed packages' own package.json and LICENSE files.
 *
 * Writes one file, ../../licenses/npm-dependencies.txt: a list of every package
 * (name, version, license, source) followed by each package's own license text
 * (MIT, ISC and BSD require the notice to travel with the code). It is plain
 * text on purpose: the repository's formatter rewrites Markdown tables, which
 * would make a generated table look stale right after `bun run format`.
 *
 * "Ships in the app" means the transitive closure of two root sets: the
 * `dependencies` of apps/desktop (externalized, packaged in app.asar) and the
 * runtime libraries Vite bundles into out/ although they are listed as
 * devDependencies (BUNDLED_ROOTS). The font packages are covered by hand in
 * THIRD_PARTY_NOTICES.md and skipped here. Tooling (vite, vitest, electron-builder,
 * typescript) is never in the closure.
 *
 * Usage (after `bun install`):  bun run notices
 *         bun run notices --check   (exit 1 when the committed files are stale)
 */
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const APP = resolve(import.meta.dirname, "..");
const REPO = resolve(APP, "../..");
export const LICENSE_TEXTS_FILE = join(REPO, "licenses", "npm-dependencies.txt");

/** devDependencies (and workspace-package dependencies) that Vite bundles into out/. */
const BUNDLED_ROOTS = [
  "react",
  "react-dom",
  "react-markdown",
  "remark-gfm",
  "lucide-react",
  "zustand",
  "@tanstack/react-hotkeys",
  "mediabunny",
  "zod",
];
/** Dependencies of the workspace packages the renderer bundles; they resolve from the package, not the app. */
const WORKSPACE_ROOTS: Array<{ name: string; from: string }> = [
  { name: "use-intl", from: join(REPO, "packages", "i18n") },
];
const SKIPPED = new Set(["@fontsource-variable/geist", "@fontsource-variable/geist-mono"]);

interface PackageJson {
  name: string;
  version: string;
  license?: string | { type: string };
  licenses?: Array<{ type: string }>;
  repository?: string | { url?: string };
  homepage?: string;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

export interface Entry {
  name: string;
  version: string;
  license: string;
  source: string;
  licenseText: string | null;
}

function readJson(path: string): PackageJson {
  return JSON.parse(readFileSync(path, "utf8")) as PackageJson;
}

/** Finds `name` the way Node would from `fromDir`, following Bun's symlinked layout. */
function locate(name: string, fromDir: string): string | null {
  let dir = fromDir;
  for (;;) {
    const candidate = join(dir, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return realpathSync(candidate);
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function licenseOf(pkg: PackageJson): string {
  if (typeof pkg.license === "string") return pkg.license;
  if (pkg.license?.type) return pkg.license.type;
  if (pkg.licenses?.length) return pkg.licenses.map((l) => l.type).join(" OR ");
  return "UNKNOWN";
}

function sourceOf(pkg: PackageJson): string {
  const repo = typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url;
  const url = repo ?? pkg.homepage ?? "";
  const cleaned = url
    .replace(/^git\+/, "")
    .replace(/\.git$/, "")
    .replace(/^git:\/\//, "https://")
    .replace(/^(?:ssh:\/\/)?git@github\.com[:/]/, "https://github.com/")
    .replace(/^github:/, "");
  // npm's "owner/repo" shorthand means GitHub.
  return /^[\w.-]+\/[\w.-]+$/.test(cleaned) ? `https://github.com/${cleaned}` : cleaned;
}

function licenseTextOf(dir: string): string | null {
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f));
  return file ? readFileSync(join(dir, file), "utf8").trim() : null;
}

export function collect(): Entry[] {
  const app = readJson(join(APP, "package.json"));
  const roots = [...Object.keys(app.dependencies ?? {}), ...BUNDLED_ROOTS];
  const seen = new Map<string, Entry>();
  const queue: Array<{ name: string; from: string }> = [
    ...roots.map((name) => ({ name, from: APP })),
    ...WORKSPACE_ROOTS,
  ];
  while (queue.length > 0) {
    const { name, from } = queue.shift()!;
    // @types/* packages are compile-time only; nothing of them reaches out/.
    if (SKIPPED.has(name) || name.startsWith("@types/")) continue;
    const dir = locate(name, from);
    if (dir === null) {
      // Optional platform builds are absent on purpose; a missing root is a real problem.
      if (from === APP || WORKSPACE_ROOTS.some((r) => r.from === from))
        throw new Error(`${name} is not installed. Run bun install first.`);
      continue;
    }
    const pkg = readJson(join(dir, "package.json"));
    const key = `${pkg.name}@${pkg.version}`;
    if (seen.has(key)) continue;
    seen.set(key, {
      name: pkg.name,
      version: pkg.version,
      license: licenseOf(pkg),
      source: sourceOf(pkg),
      licenseText: licenseTextOf(dir),
    });
    for (const dep of Object.keys({
      ...pkg.dependencies,
      ...pkg.optionalDependencies,
    })) {
      queue.push({ name: dep, from: dir });
    }
  }
  return [...seen.values()].sort((a, b) =>
    a.name === b.name ? a.version.localeCompare(b.version) : a.name.localeCompare(b.name),
  );
}

export function renderFile(entries: Entry[]): string {
  const list = entries.map(
    (e) => `${e.name}@${e.version}  ${e.license}  ${e.source || "(no source declared)"}`,
  );
  const header = [
    "Third-party npm packages that ship in Yui Invisible Assistant",
    "Generated by apps/desktop/scripts/generate-notices.ts. Do not edit by hand.",
    "Regenerate: bun run --cwd apps/desktop notices",
    "",
    "Package  License  Source",
    ...list,
  ].join("\n");
  const blocks = entries.map((e) =>
    [
      "=".repeat(78),
      `${e.name}@${e.version} (${e.license})`,
      e.source,
      "=".repeat(78),
      e.licenseText ??
        `(the package ships no license file; its package.json declares ${e.license})`,
    ].join("\n"),
  );
  return `${header}\n\n${blocks.join("\n\n")}\n`;
}

function main(): void {
  const entries = collect();
  const text = renderFile(entries);
  if (process.argv.includes("--check")) {
    if (!existsSync(LICENSE_TEXTS_FILE) || readFileSync(LICENSE_TEXTS_FILE, "utf8") !== text) {
      console.error("Third-party notices are stale. Run: bun run notices");
      process.exit(1);
    }
    return;
  }
  writeFileSync(LICENSE_TEXTS_FILE, text);
  const unknown = entries.filter((e) => e.license === "UNKNOWN" || e.licenseText === null);
  console.log(`${entries.length} packages. Without a license file or field: ${unknown.length}`);
  for (const e of unknown) console.log(`  ${e.name}@${e.version} (${e.license})`);
}

if (import.meta.main) main();
