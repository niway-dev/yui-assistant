import { describe, expect, test } from "bun:test";
import {
  affectedApps,
  buildPlan,
  changedPackageDirs,
  commitMessage,
  eventLine,
  MARKER_HEADER,
  nextMarker,
  skipReason,
} from "./dependency-release";

describe("dependency-release", () => {
  test("affectedApps keeps only the release apps, from packages and tasks", () => {
    const json = {
      packages: ["//", "@invisible-assistant/infra-db", "api", "documentation"],
      tasks: [{ package: "documentation" }, { package: "web" }],
    };
    expect(affectedApps(json)).toEqual(["web", "api"]);
    expect(affectedApps({})).toEqual([]);
  });

  test("changedPackageDirs lists distinct package directories", () => {
    expect(
      changedPackageDirs([
        "packages/infra-db/a.ts",
        "packages/infra-db/b.ts",
        "packages/domain/x.ts",
        "apps/api/y.ts",
        "packages/loose.txt",
      ]),
    ).toEqual(["packages/domain", "packages/infra-db"]);
  });

  test("skipReason handles missing, all-zero, bot and own-commit cases", () => {
    const base = { before: "abc123", actor: "csdev19", headMessage: "feat: x" };
    expect(skipReason(base)).toBeNull();
    expect(skipReason({ ...base, before: undefined })).toContain("no previous commit");
    expect(skipReason({ ...base, before: "" })).toContain("no previous commit");
    expect(skipReason({ ...base, before: "0000000000000000000000000000000000000000" })).toContain(
      "no previous commit",
    );
    expect(skipReason({ ...base, actor: "github-actions[bot]" })).toContain("bot");
    expect(
      skipReason({
        ...base,
        headMessage: commitMessage("api", ["packages/infra-db"], "abc1234").split("\n")[0],
      }),
    ).toContain("dependency-release");
  });

  test("buildPlan skips directly touched apps and names the packages for the rest", () => {
    const plan = buildPlan(["web", "api"], new Set(["web"]), ["packages/infra-db"]);
    expect(plan.direct).toEqual(["web"]);
    expect(plan.indirect).toEqual([{ app: "api", packages: ["packages/infra-db"] }]);
  });

  test("buildPlan labels a push with no changed package", () => {
    expect(buildPlan(["api"], new Set(), []).indirect[0].packages).toEqual([
      "workspace dependencies",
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

  test("commitMessage is a releasable conventional commit", () => {
    const msg = commitMessage("api", ["packages/infra-db", "packages/domain"], "abc1234");
    expect(msg.split("\n")[0]).toBe(
      "fix(api): release the packages/infra-db, packages/domain changes from abc1234",
    );
    expect(msg).toContain("See ADR 0077.");
  });
});
