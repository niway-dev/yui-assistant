import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  APPS,
  affectedApps,
  buildPlan,
  type App,
  type CommitInfo,
  dirsForPackages,
  eventLine,
  isReleasable,
  isReleaseCommit,
  MARKER_HEADER,
  nextMarker,
  parseDryRun,
  parseLog,
  parseSubject,
  plannedCommit,
  skipReason,
  turboVersion,
  WORKSPACE_NAMES,
} from "./dependency-release";

const commit = (sha: string, subject: string, files: string[], body = ""): CommitInfo => ({
  sha: sha.padEnd(40, "0"),
  subject,
  body,
  files,
});

const closures: Record<App, string[]> = {
  web: ["packages/web-ui", "packages/domain"],
  cloud: ["packages/domain", "packages/application", "packages/infra-email"],
  desktop: ["packages/overlay-core"],
};

describe("dependency-release", () => {
  test("WORKSPACE_NAMES matches each app's package.json name", () => {
    for (const app of APPS) {
      const path = join(import.meta.dir, "..", "apps", app, "package.json");
      expect(WORKSPACE_NAMES[app]).toBe(JSON.parse(readFileSync(path, "utf8")).name);
    }
  });

  test("affectedApps keeps only the release apps, from packages and tasks", () => {
    const json = {
      packages: [
        "//",
        "@invisible-assistant/infra-db",
        "api",
        "ops",
        "@invisible-assistant/cloud",
        "documentation",
      ],
      tasks: [{ package: "documentation" }, { package: "web" }],
    };
    expect(affectedApps(json)).toEqual(["web", "cloud"]);
    expect(affectedApps({ packages: ["cloud"] })).toEqual([]);
    expect(affectedApps({})).toEqual([]);
  });

  test("dirsForPackages maps workspace names to sorted directories", () => {
    const map = { "@x/b": "packages/b", "@x/a": "packages/a" };
    expect(dirsForPackages(["@x/b", "@x/a", "@x/unknown"], map)).toEqual([
      "packages/a",
      "packages/b",
    ]);
  });

  test("turboVersion strips the range operator", () => {
    expect(turboVersion({ devDependencies: { turbo: "^2.6.3" } })).toBe("2.6.3");
    expect(turboVersion({ devDependencies: { turbo: "~2.6.3" } })).toBe("2.6.3");
    expect(turboVersion({ devDependencies: { turbo: "2.6.3" } })).toBe("2.6.3");
    expect(() => turboVersion({})).toThrow("devDependencies.turbo");
  });

  test("parseDryRun skips log noise and reports unparsable output", () => {
    expect(parseDryRun('log line\n{"packages":["web"]}', "")).toEqual({
      packages: ["web"],
    });
    expect(() => parseDryRun("", `${"e".repeat(500)}`)).toThrow(/^turbo printed no JSON/);
    try {
      parseDryRun("out", "boom");
    } catch (e) {
      expect((e as Error).message).toContain("out");
      expect((e as Error).message).toContain("boom");
    }
    try {
      parseDryRun("", "e".repeat(500));
    } catch (e) {
      expect((e as Error).message.length).toBeLessThan(400);
    }
  });

  test("skipReason handles missing, all-zero, bot and trailer cases", () => {
    const base = { before: "abc123", actor: "csdev19", headMessage: "feat: x" };
    expect(skipReason(base)).toBeNull();
    expect(skipReason({ ...base, before: undefined })).toContain("no previous commit");
    expect(skipReason({ ...base, before: "" })).toContain("no previous commit");
    expect(
      skipReason({
        ...base,
        before: "0000000000000000000000000000000000000000",
      }),
    ).toContain("no previous commit");
    expect(skipReason({ ...base, actor: "github-actions[bot]" })).toContain("bot");
    const bot = plannedCommit("cloud", commit("7054f5dd", "fix(email): x", []), [
      "packages/infra-email",
    ]);
    expect(skipReason({ ...base, headMessage: `${bot.subject}\n\n${bot.body}` })).toContain(
      "dependency-release",
    );
    // A reworded subject still counts as the bot's own commit.
    expect(skipReason({ ...base, headMessage: `anything\n\n${bot.body}` })).toContain(
      "dependency-release",
    );
  });

  test("parseSubject and isReleasable follow release-please's types", () => {
    expect(parseSubject("refactor(db): a b")).toEqual({
      type: "refactor",
      scope: "db",
      bang: false,
      description: "a b",
    });
    expect(parseSubject("Update stuff")).toBeNull();
    for (const s of ["feat: a", "fix(x): a", "perf: a", "revert: a", "chore(x)!: a"])
      expect(isReleasable({ subject: s, body: "" })).toBe(true);
    for (const s of ["chore(cloud): a", "docs: a", "refactor: a", "test: a", "Update stuff"])
      expect(isReleasable({ subject: s, body: "" })).toBe(false);
    expect(isReleasable({ subject: "chore: a", body: "BREAKING CHANGE: gone" })).toBe(true);
  });

  test("plannedCommit carries the original subject, packages and short sha", () => {
    const source = commit(
      "7054f5dd",
      "refactor(email): prefix every template yui_ instead of monorepo_template_",
      ["packages/infra-email/x.ts"],
    );
    const planned = plannedCommit("cloud", source, ["packages/infra-email"]);
    expect(planned.subject).toBe(
      "fix(cloud): prefix every template yui_ instead of monorepo_template_ (packages/infra-email, 7054f5dd)",
    );
    expect(planned.body).toContain(`Dependency-Release: ${source.sha}`);
    expect(planned.body).toContain("ADR 0078");
  });

  test("plannedCommit maps feat to feat and everything else to fix", () => {
    const feat = plannedCommit("web", commit("aaaaaaaa", "feat(ui): add a thing", []), [
      "packages/web-ui",
    ]);
    expect(feat.subject).toStartWith("feat(web): add a thing (");
    for (const t of ["chore", "docs", "perf", "revert", "test"]) {
      const p = plannedCommit("web", commit("bbbbbbbb", `${t}(x): do it`, []), ["packages/web-ui"]);
      expect(p.subject).toStartWith("fix(web): do it (");
    }
  });

  test("plannedCommit marks breaking changes by bang or footer and copies the footer", () => {
    const bang = plannedCommit("cloud", commit("cccccccc", "feat(email)!: drop a template", []), [
      "packages/infra-email",
    ]);
    expect(bang.subject).toStartWith("feat(cloud)!: drop a template (");
    const footer = plannedCommit(
      "cloud",
      commit("dddddddd", "refactor(email): rename", [], "why\n\nBREAKING CHANGE: template renamed"),
      ["packages/infra-email"],
    );
    expect(footer.subject).toStartWith("fix(cloud)!: rename (");
    expect(footer.body).toContain("BREAKING CHANGE: template renamed");
    expect(footer.body.endsWith(`Dependency-Release: ${"d".repeat(8).padEnd(40, "0")}`)).toBe(true);
  });

  test("plannedCommit falls back for a non-conventional subject", () => {
    const p = plannedCommit("cloud", commit("eeeeeeee", "Update the schema", []), [
      "packages/infra-email",
    ]);
    expect(p.subject).toBe("fix(cloud): Update the schema (packages/infra-email, eeeeeeee)");
  });

  test("a direct releasable commit means the app is already counted", () => {
    const commits = [
      commit("1", "feat(cloud): endpoint", ["apps/cloud/convex/a.ts"]),
      commit("2", "refactor(email): x", ["packages/infra-email/a.ts"]),
    ];
    const plan = buildPlan(["cloud"], commits, closures);
    expect(plan.direct).toEqual(["cloud"]);
    expect(plan.indirect).toEqual([]);
  });

  test("a direct non-releasable commit does not hide a package change", () => {
    const commits = [
      commit("1", "feat(infra-email): new template", ["packages/infra-email/a.ts"]),
      commit("2", "chore(cloud): tidy", ["apps/cloud/convex/a.ts"]),
    ];
    const plan = buildPlan(["cloud"], commits, closures);
    expect(plan.direct).toEqual([]);
    expect(plan.indirect).toHaveLength(1);
    expect(plan.indirect[0].commits.map((c) => c.subject)).toEqual([
      "feat(cloud): new template (packages/infra-email, 10000000)",
    ]);
  });

  test("closure attribution: cloud gets shared-domain changes and no web-ui", () => {
    const commits = [
      commit("1", "fix(domain): a", ["packages/domain/a.ts"]),
      commit("2", "fix(ui): b", ["packages/web-ui/b.ts"]),
    ];
    const [cloud] = buildPlan(["cloud"], commits, closures).indirect;
    expect(cloud.commits.map((c) => c.source.subject)).toEqual(["fix(domain): a"]);
  });

  test("closure attribution: desktop does not get an infra-email change", () => {
    const commits = [
      commit("1", "fix(email): a", ["packages/infra-email/a.ts"]),
      commit("2", "fix(core): b", ["packages/overlay-core/b.ts"]),
    ];
    const plan = buildPlan(["cloud", "desktop"], commits, closures);
    const byApp = Object.fromEntries(
      plan.indirect.map((i) => [i.app, i.commits.map((c) => c.source.subject)]),
    );
    expect(byApp.cloud).toEqual(["fix(email): a"]);
    expect(byApp.desktop).toEqual(["fix(core): b"]);
  });

  test("one commit per source commit, oldest first, using only the packages the app uses", () => {
    const commits = [
      commit("2", "fix(domain): newer", ["packages/domain/a.ts", "packages/overlay-core/b.ts"]),
      commit("1", "fix(email): older", ["packages/infra-email/a.ts"]),
    ];
    const [cloud] = buildPlan(["cloud"], commits, closures).indirect;
    expect(cloud.commits.map((c) => c.source.subject)).toEqual([
      "fix(email): older",
      "fix(domain): newer",
    ]);
    expect(cloud.commits[1].packages).toEqual(["packages/domain"]);
  });

  test("a direct non-releasable commit alone produces no bot commit", () => {
    const commits = [commit("1", "chore(cloud): tidy a comment", ["apps/cloud/convex/a.ts"])];
    const plan = buildPlan(["cloud"], commits, closures);
    expect(plan.direct).toEqual([]);
    expect(plan.indirect).toEqual([{ app: "cloud", commits: [] }]);
  });

  test("a root bun.lock commit yields one bot commit per affected app, labelled root", () => {
    const commits = [commit("1a2b3c4d", "fix(deps): bump zod to 4.3.7", ["bun.lock"])];
    const plan = buildPlan(["cloud", "web"], commits, closures);
    expect(plan.indirect.map((i) => i.commits.map((c) => c.subject))).toEqual([
      ["fix(cloud): bump zod to 4.3.7 (root, 1a2b3c4d)"],
      ["fix(web): bump zod to 4.3.7 (root, 1a2b3c4d)"],
    ]);
    expect(plan.indirect[0].commits[0].packages).toEqual(["root"]);
  });

  test("a merged release PR never produces another release", () => {
    const release = commit("b0bd4fd3", "chore(main): release cloud 1.0.1 (#416)", [
      ".release-please-manifest.json",
      "apps/cloud/package.json",
      "bun.lock",
    ]);
    expect(buildPlan(["cloud"], [release], closures).indirect).toEqual([
      { app: "cloud", commits: [] },
    ]);

    const domain = commit("1a2b3c4d", "fix(domain): a", ["packages/domain/a.ts"]);
    const plan = buildPlan(["cloud"], [release, domain], closures);
    expect(plan.indirect[0].commits.map((c) => c.source.subject)).toEqual(["fix(domain): a"]);
  });

  test("isReleaseCommit needs both the release subject and only release files", () => {
    const title = "chore(main): release cloud 1.0.1 (#416)";
    const sync = "chore: sync bun.lock with the release versions";
    expect(isReleaseCommit(commit("1", title, ["apps/cloud/CHANGELOG.md", "bun.lock"]))).toBe(true);
    // Merged without squash, the lockfile sync arrives as its own commit.
    expect(isReleaseCommit(commit("2", sync, ["bun.lock"]))).toBe(true);
    // A real dependency change is never skipped, whatever its title or files.
    expect(isReleaseCommit(commit("3", title, ["bun.lock", "packages/domain/a.ts"]))).toBe(false);
    expect(isReleaseCommit(commit("4", title, ["bun.lock", "package.json"]))).toBe(false);
    expect(isReleaseCommit(commit("5", "chore(deps): bump", ["bun.lock"]))).toBe(false);
  });

  test("chore(cloud) plus a root bun.lock commit: cloud gets the bun.lock commit only", () => {
    const commits = [
      commit("2", "chore(cloud): tidy", ["apps/cloud/convex/a.ts"]),
      commit("1", "chore(deps): bump", ["bun.lock"]),
    ];
    const [cloud] = buildPlan(["cloud"], commits, closures).indirect;
    expect(cloud.commits.map((c) => c.source.subject)).toEqual(["chore(deps): bump"]);
  });

  test("chore(cloud) plus an infra-email commit: cloud gets the infra-email commit only", () => {
    const commits = [
      commit("2", "chore(cloud): tidy", ["apps/cloud/convex/a.ts"]),
      commit("1", "fix(email): a", ["packages/infra-email/a.ts"]),
    ];
    const [cloud] = buildPlan(["cloud"], commits, closures).indirect;
    expect(cloud.commits.map((c) => c.source.subject)).toEqual(["fix(email): a"]);
  });

  test("a re-run over a range with the bot commit does not duplicate it", () => {
    const source = commit("7054f5dd", "fix(email): a", ["packages/infra-email/a.ts"]);
    const bot = plannedCommit("cloud", source, ["packages/infra-email"]);
    const botCommit = commit("9", bot.subject, ["apps/cloud/.dependency-release"], bot.body);
    const plan = buildPlan(["cloud"], [botCommit, source], closures);
    expect(plan.direct).toEqual([]);
    expect(plan.indirect[0].commits).toEqual([]);
  });

  test("parseLog reads sha, subject, body and files", () => {
    const text =
      "\x01abc\x00feat: x\x00body line\x00\n\na.ts\nb.ts\n\x01def\x00fix: y\x00\x00\n\nc.ts\n";
    expect(parseLog(text)).toEqual([
      {
        sha: "abc",
        subject: "feat: x",
        body: "body line",
        files: ["a.ts", "b.ts"],
      },
      { sha: "def", subject: "fix: y", body: "", files: ["c.ts"] },
    ]);
  });

  test("nextMarker adds the header to a new file and truncates old events", () => {
    expect(nextMarker(null, "a 2026 packages/x")).toBe(`${MARKER_HEADER}\na 2026 packages/x\n`);
    let text: string | null = null;
    for (let i = 0; i < 25; i++) text = nextMarker(text, eventLine(`s${i}`, "d", ["packages/x"]));
    const events = text!.split("\n").filter((l) => l && !l.startsWith("#"));
    expect(events).toHaveLength(20);
    expect(events[0]).toStartWith("s5 ");
    expect(events[19]).toStartWith("s24 ");
    expect(text!.startsWith("#")).toBe(true);
  });
});
