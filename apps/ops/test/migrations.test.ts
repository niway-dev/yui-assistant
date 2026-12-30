import { getMigrations } from "better-auth/db/migration";
import { describe, expect, it } from "vitest";
import { makeAuth } from "../src/auth";
import { testEnv } from "./helpers";

describe("D1 migrations", () => {
  it("apply cleanly and create the Better Auth and features tables", async () => {
    const { results } = await testEnv.DB.prepare(
      "select name from sqlite_master where type = 'table' order by name",
    ).all<{ name: string }>();
    expect(results.map((row) => row.name)).toEqual(
      expect.arrayContaining([
        "account",
        "featureGrant",
        "featureState",
        "rateLimit",
        "session",
        "user",
        "verification",
      ]),
    );
  });

  it("leave nothing for Better Auth to create or add", async () => {
    const plan = await getMigrations(makeAuth(testEnv).options);
    expect(plan.toBeCreated).toEqual([]);
    expect(plan.toBeAdded).toEqual([]);
    expect(plan.toBeAddedIndexes).toEqual([]);
    expect(plan.unsafeChanges).toEqual([]);
    expect(plan.schemaProblems).toEqual([]);
  });

  it("create the unique featureGrant userId+key index", async () => {
    const { results } = await testEnv.DB.prepare('pragma index_list("featureGrant")').all<{
      name: string;
      unique: number;
    }>();
    expect(results).toContainEqual(
      expect.objectContaining({ name: "featureGrant_userId_key_uidx", unique: 1 }),
    );

    const { results: columns } = await testEnv.DB.prepare(
      'pragma index_info("featureGrant_userId_key_uidx")',
    ).all<{ name: string }>();
    expect(columns.map((column) => column.name)).toEqual(["userId", "key"]);
  });

  it("let a grant name a Yui Cloud account that ops does not store", async () => {
    const { results } = await testEnv.DB.prepare('pragma foreign_key_list("featureGrant")').all();
    expect(results).toEqual([]);

    await testEnv.DB.prepare(
      `insert into "featureGrant" ("id", "userId", "key", "source", "decidedBy", "createdAt")
       values ('g1', 'yui-ana', 'cloud-sync', 'granted', null, '2026-01-01T00:00:00.000Z')`,
    ).run();
    const stored = await testEnv.DB.prepare('select "userId" from "featureGrant" where "id" = ?')
      .bind("g1")
      .first<{ userId: string }>();
    expect(stored).toEqual({ userId: "yui-ana" });
  });
});
