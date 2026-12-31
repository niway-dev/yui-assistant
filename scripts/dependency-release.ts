/**
 * Carries shared-package changes into the release of the apps that bundle them.
 *
 *   bun scripts/dependency-release.ts             # CI: plan, commit and push to main
 *   bun scripts/dependency-release.ts --dry-run   # print the plan, write and commit nothing
 *
 * Environment: BEFORE_SHA (the commit to diff from: the push's `github.event.before`, or the
 * `base` input of a manual dispatch), GITHUB_ACTOR.
 *
 * Why: release-please assigns a commit to an app only by the directory it touches
 * (ADR 0077). A push that changes only `packages/domain` therefore never reaches the cloud
 * release, and the live backend keeps running old code. Turbo knows the dependency graph, so
 * it decides which apps a push affects and which packages each app bundles.
 *
 * For every app that a push affects but that has no releasable commit of its own in the
 * range, the script makes ONE bot commit per original package commit that touches that app's
 * dependency closure. Each bot commit carries the original subject, so it shows up under the
 * app's own changelog, and a `Dependency-Release: <sha>` trailer naming the original commit.
 * It also appends one line to `apps/<app>/.dependency-release`, because a commit needs a file
 * inside the app's directory for release-please to count it.
 *
 * The type of the original commit is never used to skip anything: every change that reaches
 * an app's bundle surfaces in that app's release PR, and the owner decides when to merge it.
 * A per-package node-workspace release was rejected (no per-package versions, tags or
 * changelogs). See ADR 0078.
 *
 * Loop guard: a push made with GITHUB_TOKEN starts no other workflow, but the script still
 * refuses to act when the bot made the push or HEAD carries the trailer.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

/** The release units: directory names under `apps/`. */
export const APPS = ["web", "cloud", "desktop", "ops"] as const;
export type App = (typeof APPS)[number];

/** The Turbo workspace package name of each app, from `apps/<app>/package.json`. */
export const WORKSPACE_NAMES: Record<App, string> = {
  web: "web",
  cloud: "@invisible-assistant/cloud",
  desktop: "desktop",
  ops: "ops",
};

export const MARKER_FILE = ".dependency-release";
export const MARKER_HEADER =
  "# Appended by scripts/dependency-release.ts when a shared package this app bundles changes.\n" +
  "# release-please counts commits by directory, so a line here carries that change into the\n" +
  "# next release. Safe to truncate to the last ~20 lines. See ADR 0078.";
export const MAX_EVENT_LINES = 20;
export const TRAILER = "Dependency-Release";

const BOT = {
  name: "github-actions[bot]",
  email: "41898282+github-actions[bot]@users.noreply.github.com",
};
const OWN_TRAILER = new RegExp(`^${TRAILER}: [0-9a-f]{7,40}\\s*$`, "m");
const TRAILER_SHA = new RegExp(`^${TRAILER}: ([0-9a-f]{7,40})\\s*$`, "m");
const CONVENTIONAL = /^([a-z]+)(?:\(([^)]*)\))?(!)?: (.+)$/;
const BREAKING_FOOTER = /^BREAKING[ -]CHANGE: .+$/m;
/** The two commits of a release PR: release-please's own and the lockfile sync after it. */
const RELEASE_SUBJECT = new RegExp(
  `^chore\\(main\\): release (?:${APPS.join("|")}) \\d+\\.\\d+\\.\\d+|^chore: sync bun\\.lock with the release versions$`,
);
/** The only files those commits change. */
const RELEASE_FILES =
  /^(?:\.release-please-manifest\.json|bun\.lock|apps\/[^/]+\/(?:package\.json|CHANGELOG\.md))$/;
/** Root files that turbo treats as global: a change marks every app affected. */
const ROOT_FILES = new Set(["package.json", "bun.lock", "turbo.json"]);
const ROOT_LABEL = "root";
const RELEASABLE_TYPES = new Set(["feat", "fix", "perf", "revert"]);

/** A non-merge commit of the pushed range with the files it changed. */
export interface CommitInfo {
  sha: string;
  subject: string;
  body: string;
  files: string[];
}

/** One bot commit to make: one app, one original commit. */
export interface PlannedCommit {
  app: App;
  source: CommitInfo;
  /** Closure directories (`packages/<dir>`) the source commit changed for this app. */
  packages: string[];
  subject: string;
  body: string;
}

export interface Plan {
  /** Affected apps with a releasable commit of their own: release-please already counts them. */
  direct: App[];
  /** Affected apps with none, with one planned bot commit per original commit. */
  indirect: { app: App; commits: PlannedCommit[] }[];
}

export interface ParsedSubject {
  type: string;
  scope: string | null;
  bang: boolean;
  description: string;
}

/** Parses `type(scope)!: description`, or null when the subject is not conventional. */
export function parseSubject(subject: string): ParsedSubject | null {
  const m = CONVENTIONAL.exec(subject.trim());
  if (!m) return null;
  return {
    type: m[1],
    scope: m[2] ?? null,
    bang: m[3] === "!",
    description: m[4],
  };
}

export function isBreaking(commit: Pick<CommitInfo, "subject" | "body">): boolean {
  return (parseSubject(commit.subject)?.bang ?? false) || BREAKING_FOOTER.test(commit.body);
}

/** True when release-please would count the commit toward a release. */
export function isReleasable(commit: Pick<CommitInfo, "subject" | "body">): boolean {
  const parsed = parseSubject(commit.subject);
  if (!parsed) return false;
  return RELEASABLE_TYPES.has(parsed.type) || isBreaking(commit);
}

/** True for a merged release PR, whose `bun.lock` change only records the new app version. */
export function isReleaseCommit(commit: Pick<CommitInfo, "subject" | "files">): boolean {
  return RELEASE_SUBJECT.test(commit.subject) && commit.files.every((f) => RELEASE_FILES.test(f));
}

/** Apps present in `turbo run ... --dry=json` output, in APPS order. Ignores everything else. */
export function affectedApps(dryRun: {
  packages?: string[];
  tasks?: { package?: string }[];
}): App[] {
  const names = new Set([
    ...(dryRun.packages ?? []),
    ...(dryRun.tasks ?? []).map((t) => t.package ?? ""),
  ]);
  return APPS.filter((app) => names.has(WORKSPACE_NAMES[app]));
}

/** Parses turbo's `--dry=json` output; on failure the error carries the start of the output. */
export function parseDryRun(stdout: string, stderr: string): ReturnType<typeof JSON.parse> {
  const start = stdout.indexOf("{");
  if (start === -1) {
    const output = `${stdout}\n${stderr}`.trim().slice(0, 300);
    throw new Error(`turbo printed no JSON. Output starts with: ${output}`);
  }
  return JSON.parse(stdout.slice(start));
}

/** The turbo version pinned in the root package.json, without its range operator. */
export function turboVersion(rootPackageJson: {
  devDependencies?: Record<string, string>;
}): string {
  const range = rootPackageJson.devDependencies?.turbo;
  if (!range) throw new Error("root package.json has no devDependencies.turbo");
  return range.replace(/^[\^~]/, "");
}

/** Maps workspace names (from turbo) to their `packages/<dir>` directories, sorted. */
export function dirsForPackages(names: string[], nameToDir: Record<string, string>): string[] {
  const dirs = new Set<string>();
  for (const name of names) if (nameToDir[name]) dirs.add(nameToDir[name]);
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
    return "no previous commit for this run (new branch, or dispatch without a base)";
  if (input.actor === "github-actions[bot]") return "the push was made by github-actions[bot]";
  if (OWN_TRAILER.test(input.headMessage)) return "HEAD is a dependency-release commit";
  return null;
}

function touchesDir(files: string[], dir: string): boolean {
  return files.some((f) => f.startsWith(`${dir}/`));
}

/** The bot commit for one (app, source commit). */
export function plannedCommit(app: App, source: CommitInfo, packages: string[]): PlannedCommit {
  const parsed = parseSubject(source.subject);
  const breaking = isBreaking(source);
  const type = parsed?.type === "feat" ? "feat" : "fix";
  const bang = breaking ? "!" : "";
  const description = parsed ? parsed.description : source.subject.trim();
  const short = source.sha.slice(0, 8);
  const subject = `${type}(${app})${bang}: ${description} (${[...packages, short].join(", ")})`;
  const footer = BREAKING_FOOTER.exec(source.body)?.[0];
  const body =
    `Shared packages the ${app} bundles changed in ${short} without a commit in apps/${app}; ` +
    `release-please counts commits by directory, so this commit carries the change into the ` +
    `next ${app} release. See ADR 0078.\n\n` +
    `${footer ? `${footer}\n` : ""}${TRAILER}: ${source.sha}`;
  return { app, source, packages, subject, body };
}

/**
 * Decides, per affected app, whether release-please already counts the push and otherwise which
 * bot commits to make. `commits` are the non-merge commits of the range, newest first.
 * `closures` maps each app to the `packages/<dir>` directories it depends on (from turbo).
 * Pure: no git, no file system.
 */
export function buildPlan(
  affected: App[],
  commits: CommitInfo[],
  closures: Record<App, string[]>,
): Plan {
  const plan: Plan = { direct: [], indirect: [] };
  for (const app of affected) {
    const appDir = `apps/${app}`;
    const own = commits.filter((c) => touchesDir(c.files, appDir));
    const counted = own.some((c) => !OWN_TRAILER.test(c.body) && isReleasable(c));
    if (counted) {
      plan.direct.push(app);
      continue;
    }
    // Source commits a bot commit already covers (a re-run over the same range).
    const covered = new Set(
      own.flatMap((c) => {
        const sha = TRAILER_SHA.exec(c.body)?.[1];
        return sha ? [sha] : [];
      }),
    );
    const planned: PlannedCommit[] = [];
    // Oldest first, so the bot commits keep the order of the originals.
    for (const source of [...commits].reverse()) {
      if (OWN_TRAILER.test(source.body)) continue;
      // Counting it would open an empty release after every release.
      if (isReleaseCommit(source)) continue;
      if ([...covered].some((sha) => source.sha.startsWith(sha) || sha.startsWith(source.sha))) {
        continue;
      }
      const used = closures[app].filter((dir) => touchesDir(source.files, dir));
      // Root files turbo treats as global inputs count like a package, labelled `root`.
      if (source.files.some((f) => ROOT_FILES.has(f))) used.push(ROOT_LABEL);
      if (used.length > 0) planned.push(plannedCommit(app, source, used));
    }
    plan.indirect.push({ app, commits: planned });
  }
  return plan;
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

/** Parses `git log --format=%x01%H%x00%s%x00%b%x00 --name-only` output. */
export function parseLog(text: string): CommitInfo[] {
  return text
    .split("\x01")
    .filter((r) => r.trim() !== "")
    .map((record) => {
      const [sha, subject, body, rest] = record.split("\x00");
      return {
        sha: sha.trim(),
        subject,
        body: body.trim(),
        files: (rest ?? "").split("\n").filter((l) => l.trim() !== ""),
      };
    });
}

function run(args: string[], cwd: string, allowFail = false): string {
  const proc = Bun.spawnSync(args, { cwd, stdout: "pipe", stderr: "pipe" });
  if (proc.exitCode !== 0 && !allowFail) {
    throw new Error(`${args.join(" ")} failed: ${proc.stderr.toString().trim()}`);
  }
  return proc.stdout.toString().trim();
}

function turboDry(root: string, version: string, filter: string): ReturnType<typeof JSON.parse> {
  const args = ["bunx", `turbo@${version}`, "run", "build", `--filter=${filter}`, "--dry=json"];
  const proc = Bun.spawnSync(args, {
    cwd: root,
    stdout: "pipe",
    stderr: "pipe",
  });
  return parseDryRun(proc.stdout.toString(), proc.stderr.toString());
}

/** workspace name -> `packages/<dir>`, read from the checked-in package.json files. */
function workspaceDirs(root: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const entry of readdirSync(join(root, "packages"), {
    withFileTypes: true,
  })) {
    const file = join(root, "packages", entry.name, "package.json");
    if (!entry.isDirectory() || !existsSync(file)) continue;
    const name = JSON.parse(readFileSync(file, "utf8")).name;
    if (name) map[name] = `packages/${entry.name}`;
  }
  return map;
}

function main(): void {
  const root = resolve(import.meta.dir, "..");
  const dry = process.argv.includes("--dry-run");
  const before = process.env.BEFORE_SHA;
  const headMessage = run(["git", "log", "-1", "--format=%B"], root);

  const skip = skipReason({
    before,
    actor: process.env.GITHUB_ACTOR,
    headMessage,
  });
  if (skip) return void console.log(`dependency-release: skipped, ${skip}.`);
  const base = run(["git", "rev-parse", "--verify", "--quiet", `${before}^{commit}`], root, true);
  if (base === "") {
    return void console.log(
      `dependency-release: skipped, ${before} is not in this checkout (fetch full history).`,
    );
  }

  const version = turboVersion(JSON.parse(readFileSync(join(root, "package.json"), "utf8")));
  const affected = affectedApps(turboDry(root, version, `...[${base}]`));
  const nameToDir = workspaceDirs(root);
  const closures = Object.fromEntries(
    APPS.map((app) => [
      app,
      affected.includes(app)
        ? dirsForPackages(
            turboDry(root, version, `${WORKSPACE_NAMES[app]}^...`).packages ?? [],
            nameToDir,
          )
        : [],
    ]),
  ) as Record<App, string[]>;
  const commits = parseLog(
    run(
      [
        "git",
        "log",
        "--no-merges",
        "--name-only",
        "--format=%x01%H%x00%s%x00%b%x00",
        `${base}..HEAD`,
      ],
      root,
    ),
  );
  const plan = buildPlan(affected, commits, closures);

  console.log(`dependency-release: ${base.slice(0, 8)}..HEAD (${commits.length} commits)`);
  console.log(`  affected by turbo:        ${affected.join(", ") || "(none)"}`);
  console.log(`  already counted (direct): ${plan.direct.join(", ") || "(none)"}`);
  console.log(
    `  only through packages:    ${plan.indirect.map((i) => i.app).join(", ") || "(none)"}`,
  );

  const planned = plan.indirect.flatMap((i) => i.commits);
  if (planned.length === 0) {
    return void console.log(
      plan.direct.length > 0
        ? `Nothing to do: ${plan.direct.join(", ")} already counted by release-please.`
        : "Nothing to do: no release app is affected by this push.",
    );
  }
  if (dry) {
    console.log("Dry run: would commit");
    for (const c of planned) console.log(`  ${c.subject}`);
    return;
  }

  const date = new Date().toISOString();
  run(["git", "config", "user.name", BOT.name], root);
  run(["git", "config", "user.email", BOT.email], root);
  for (const c of planned) {
    const file = join(root, "apps", c.app, MARKER_FILE);
    const existing = existsSync(file) ? readFileSync(file, "utf8") : null;
    const line = eventLine(c.source.sha.slice(0, 8), date, c.packages);
    writeFileSync(file, nextMarker(existing, line));
    run(["git", "add", `apps/${c.app}/${MARKER_FILE}`], root);
    run(["git", "commit", "-m", `${c.subject}\n\n${c.body}`], root);
  }
  const push = Bun.spawnSync(["git", "push", "origin", "HEAD:main"], {
    cwd: root,
  });
  if (push.exitCode !== 0) {
    run(["git", "pull", "--rebase", "origin", "main"], root);
    run(["git", "push", "origin", "HEAD:main"], root);
  }
  console.log(`Committed and pushed ${planned.length} commit(s).`);
}

if (import.meta.main) main();
