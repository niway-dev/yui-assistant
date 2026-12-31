import { describe, expect, it } from "vitest";
import { afterStartReply } from "./after-start-reply";

describe("afterStartReply", () => {
  it("does not resolve within the microtasks that send an IPC reply", async () => {
    let resolved = false;
    const waiting = afterStartReply().then(() => {
      resolved = true;
    });
    for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
    expect(resolved).toBe(false);
    await waiting;
  });
});
