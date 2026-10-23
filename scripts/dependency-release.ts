/**
 * Carries shared-package changes into the release of the apps that bundle them.
 *
 *   bun scripts/dependency-release.ts             # CI: plan, commit and push to main
 *   bun scripts/dependency-release.ts --dry-run   # print the plan, write and commit nothing
 *
 * Environment: BEFORE_SHA (the push's previous commit, `github.event.before`), GITHUB_ACTOR.
 *
 * Why: release-please assigns a commit to an app only by the directory it touches
 * (ADR 0077). A push that changes only `packages/infra-db` therefore never reaches the API
 * release, and the live Worker keeps running old code. Turbo knows the dependency graph, so
 * it decides which apps a push affects. For each app affected only through a dependency this
 * script appends one line to `apps/<app>/.dependency-release` and commits it as
 * `fix(<app>): ...`, which release-please counts as a releasable change for that app.
 * A per-package node-workspace release was rejected: the owner wants no per-package versions,
 * tags or changelogs. See the amendment in ADR 0077.
 *
 * Loop guard: a push made with GITHUB_TOKEN starts no other workflow, but the script still
 * refuses to act when the bot made the push or HEAD is one of its own commits.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

/** The release units: workspace name equals the directory under `apps/`. */
export const APPS = ["web", "api", "desktop"] as const;
export type App = (typeof APPS)[number];

export const MARKER_FILE = ".dependency-release";
export const MARKER_HEADER =
  "# Appended by scripts/dependency-release.ts when a shared package this app bundles changes.\n" +
  "# release-please counts commits by directory, so a line here carries that change into the\n" +
  "# next release. Safe to truncate to the last ~20 lines. See ADR 0077.";
export const MAX_EVENT_LINES = 20;

const BOT = {
  name: "github-actions[bot]",
  email: "41898282+github-actions[bot]@users.noreply.github.com",
};
const OWN_COMMIT = /^fix\((?:web|api|desktop)\): release the .+ changes from [0-9a-f]+/;

/** Apps present in `turbo run ... --dry=json` output, in APPS order. Ignores everything else. */
export function affectedApps(dryRun: {
  packages?: string[];
  tasks?: { package?: string }[];
}): App[] {
  const names = new Set([
    ...(dryRun.packages ?? []),
    ...(dryRun.tasks ?? []).map((t) => t.package ?? ""),
  ]);
  return APPS.filter((app) => names.has(app));
}

/** Distinct `packages/<name>` directories among changed file paths, sorted. */
export function changedPackageDirs(files: string[]): string[] {
  const dirs = new Set<string>();
  for (const file of files) {
    const match = /^(packages\/[^/]+)\//.exec(file.trim());
    if (match) dirs.add(match[1]);
  }
  return [...dirs].sort();
}

/** Why the script must do nothing, or null when it may proceed. */
export function skipReason(input: {
  before: string | undefined;
  actor: string | undefined;
  headMessage: string;
}): string | null {
  const before = input.before?.trim() ?? "";
  if (before === "" || /^0+$/.test(before))
    return "no previous commit for this run (new branch or manual dispatch)";
  if (input.actor === "github-actions[bot]") return "the push was made by github-actions[bot]";
  if (OWN_COMMIT.test(input.headMessage)) return "HEAD is a dependency-release commit";
  return null;
}

export interface Plan {
  /** Apps the push touched directly: release-please already counts them. */
  direct: App[];
  /** Apps affected only through a dependency, each with the shared packages that changed. */
  indirect: { app: App; packages: string[] }[];
}

export function buildPlan(
  affected: App[],
  touchedApps: Set<string>,
  changedPackages: string[],
): Plan {
  const direct = affected.filter((app) => touchedApps.has(app));
  const packages = changedPackages.length > 0 ? changedPackages : ["workspace dependencies"];
  const indirect = affected
    .filter((app) => !touchedApps.has(app))
    .map((app) => ({ app, packages }));
  return { direct, indirect };
}

export function eventLine(sha: string, date: string, packages: string[]): string {
  return `${sha} ${date} ${packages.join(" ")}`;
}

/** Marker file text after adding one event: header kept, only the last MAX_EVENT_LINES events. */
export function nextMarker(existing: string | null, line: string): string {
  const events = (existing ?? "")
    .split("\n")
    .filter((l) => l.trim() !== "" && !l.startsWith("#"))
    .concat(line)
    .slice(-MAX_EVENT_LINES);
  return `${MARKER_HEADER}\n${events.join("\n")}\n`;
}

export function commitMessage(app: App, packages: string[], sha: string): string {
  const list = packages.join(", ");
  return (
    `fix(${app}): release the ${list} changes from ${sha}\n\n` +
    `Shared packages the ${app} bundles changed without a commit in apps/${app}; release-please counts ` +
    `commits by directory, so this commit carries them into the next ${app} release. See ADR 0077.`
  );
}

function run(args: string[], cwd: string, allowFail = false): string {
  const proc = Bun.spawnSync(args, { cwd, stdout: "pipe", stderr: "pipe" });
  if (proc.exitCode !== 0 && !allowFail) {
    throw new Error(`${args.join(" ")} failed: ${proc.stderr.toString().trim()}`);
  }
  return proc.stdout.toString().trim();
}

function lines(text: string): string[] {
  return text.split("\n").filter((l) => l.trim() !== "");
}

function main(): void {
  const root = resolve(import.meta.dir, "..");
  const dry = process.argv.includes("--dry-run");
  const before = process.env.BEFORE_SHA;
  const headMessage = run(["git", "log", "-1", "--format=%s"], root);

  const skip = skipReason({ before, actor: process.env.GITHUB_ACTOR, headMessage });
  if (skip) return void console.log(`dependency-release: skipped, ${skip}.`);
  const base = run(["git", "rev-parse", "--verify", "--quiet", `${before}^{commit}`], root, true);
  if (base === "") {
    return void console.log(
      `dependency-release: skipped, ${before} is not in this checkout (fetch full history).`,
    );
  }

  const turbo = run(["bunx", "turbo", "run", "build", `--filter=...[${base}]`, "--dry=json"], root);
  const affected = affectedApps(JSON.parse(turbo.slice(turbo.indexOf("{"))));
  const touchedApps = new Set(
    APPS.filter(
      (app) => run(["git", "diff", "--name-only", base, "HEAD", "--", `apps/${app}/`], root) !== "",
    ),
  );
  const changed = changedPackageDirs(
    lines(run(["git", "diff", "--name-only", base, "HEAD", "--", "packages/"], root)),
  );
  const plan = buildPlan(affected, touchedApps, changed);

  console.log(`dependency-release: ${base.slice(0, 8)}..HEAD`);
  console.log(`  affected by turbo:      ${affected.join(", ") || "(none)"}`);
  console.log(`  touched directly:       ${plan.direct.join(", ") || "(none)"}`);
  console.log(
    `  only through packages:  ${plan.indirect.map((i) => i.app).join(", ") || "(none)"}`,
  );
  console.log(`  changed shared packages: ${changed.join(", ") || "(none)"}`);

  if (plan.indirect.length === 0) {
    return void console.log(
      plan.direct.length > 0
        ? `Nothing to do: ${plan.direct.join(", ")} touched directly, release-please already counts it.`
        : "Nothing to do: no release app is affected by this push.",
    );
  }
  if (dry)
    return void console.log(
      "Dry run: would commit " +
        plan.indirect.map((i) => `fix(${i.app}): ... [${i.packages.join(", ")}]`).join("; "),
    );

  const sha = run(["git", "rev-parse", "--short", "HEAD"], root);
  const date = new Date().toISOString();
  run(["git", "config", "user.name", BOT.name], root);
  run(["git", "config", "user.email", BOT.email], root);
  for (const { app, packages } of plan.indirect) {
    const file = join(root, "apps", app, MARKER_FILE);
    const existing = existsSync(file) ? readFileSync(file, "utf8") : null;
    writeFileSync(file, nextMarker(existing, eventLine(sha, date, packages)));
    run(["git", "add", `apps/${app}/${MARKER_FILE}`], root);
    run(["git", "commit", "-m", commitMessage(app, packages, sha)], root);
  }
  const push = Bun.spawnSync(["git", "push", "origin", "HEAD:main"], { cwd: root });
  if (push.exitCode !== 0) {
    run(["git", "pull", "--rebase", "origin", "main"], root);
    run(["git", "push", "origin", "HEAD:main"], root);
  }
  console.log(`Committed and pushed: ${plan.indirect.map((i) => i.app).join(", ")}.`);
}

if (import.meta.main) main();
