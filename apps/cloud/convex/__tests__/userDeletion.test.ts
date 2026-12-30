import { describe, expect, it } from "vitest";

import {
  authRows,
  deleteAuthUser,
  deployment,
  network,
  seedUser,
  setupTestDeployment,
  userByEmail,
} from "../../tests/helpers";

setupTestDeployment();

describe("user.onDelete trigger", () => {
  it("runs deleteUserData in the deleting transaction, with ids only in the log", async () => {
    const t = deployment();
    const ada = await seedUser(t, "ada@example.com", "Ada Lovelace");
    await seedUser(t, "grace@example.com", "Grace Hopper");

    network.logs = [];
    await deleteAuthUser(t, ada._id);

    const remaining = (await authRows(t, "user")).map((row) => row.email);
    expect(remaining).toEqual(["grace@example.com"]);
    expect((await authRows(t, "user")).some((row) => row._id === ada._id)).toBe(false);

    const eventLine = network.logs.find((line) => line.includes('"name":"user.deleted"'));
    expect(eventLine).toBeDefined();
    expect(JSON.parse(eventLine!)).toEqual({ name: "user.deleted", userId: ada._id });

    const allLogs = network.logs.join("\n");
    expect(allLogs).not.toContain("ada@example.com");
    expect(allLogs).not.toContain("Ada Lovelace");
    expect(allLogs).not.toContain("grace@example.com");
  });

  it("deletes a user created through the real sign-in component", async () => {
    const t = deployment();
    await seedUser(t, "ada@example.com");
    const ada = await userByEmail(t, "ada@example.com");
    network.logs = [];

    await deleteAuthUser(t, ada._id);

    expect(await authRows(t, "user")).toEqual([]);
    expect(network.logs.join("\n")).toContain(
      JSON.stringify({ name: "user.deleted", userId: ada._id }),
    );
  });
});
