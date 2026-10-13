import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startSherpaServer } from "./sherpa-process";

let userData: string;

beforeEach(() => {
  userData = mkdtempSync(join(tmpdir(), "sherpa-process-"));
});
afterEach(() => {
  rmSync(userData, { recursive: true, force: true });
});

/**
 * A child that stays alive and ignores every argument: `sh -c 'sleep 30' sh
 * --port=… …` runs the sleep and takes the server flags as positional
 * parameters it never reads. It stands in for a server that is still loading.
 */
const sleepingChild = { file: "/bin/sh", argsPrefix: ["-c", "sleep 30", "sh"] };

describe("startSherpaServer", () => {
  /**
   * A refused connection fails at once, so a loop with no pause spins: the
   * 2026-10-13 audit counted 61 attempts in 19 ms while the model loaded.
   */
  it("spaces readiness probes at least 250 ms apart", async () => {
    const probedAt: number[] = [];
    const handle = await startSherpaServer({
      userData,
      command: sleepingChild,
      findFreePort: async () => 1,
      probe: async () => {
        probedAt.push(Date.now());
        return probedAt.length >= 3;
      },
    });
    try {
      expect(probedAt).toHaveLength(3);
      for (let i = 1; i < probedAt.length; i += 1) {
        expect(probedAt[i]! - probedAt[i - 1]!).toBeGreaterThanOrEqual(245);
      }
    } finally {
      await handle.stop();
    }
  });

  /**
   * A spawn failure emits `error` on the child; with no listener Node throws it
   * as an uncaught exception in main. It must reject the start instead.
   */
  it("rejects the start with the spawn error instead of throwing it at the process", async () => {
    const missing = join(userData, "no-such-binary");
    await expect(
      startSherpaServer({
        userData,
        command: { file: missing, argsPrefix: [] },
        findFreePort: async () => 1,
        probe: async () => false,
        readinessTimeoutMs: 5_000,
      }),
    ).rejects.toThrow(/ENOENT/);
  });
});
