import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { clearSinks, setLogLevel } from "./log";
import { installLogging, resolveLogLevel } from "./install";

const dirsToClean: string[] = [];

afterEach(async () => {
  clearSinks();
  setLogLevel("info");
  while (dirsToClean.length > 0) {
    const dir = dirsToClean.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

describe("resolveLogLevel", () => {
  it("uses OVERLAY_LOG_LEVEL when it names a level, debug in dev, info in production", () => {
    expect(resolveLogLevel({ OVERLAY_LOG_LEVEL: "warn" }, false)).toBe("warn");
    expect(resolveLogLevel({ OVERLAY_LOG_LEVEL: "nonsense" }, false)).toBe("info");
    expect(resolveLogLevel({}, true)).toBe("debug");
    expect(resolveLogLevel({}, false)).toBe("info");
  });
});

describe("installLogging", () => {
  it("creates the logs directory under userData and logs one app.started record", async () => {
    const userData = await mkdtemp(join(tmpdir(), "userdata-"));
    dirsToClean.push(userData);
    const installed = installLogging({ userData, isDev: false, env: {}, appVersion: "1.2.3" });
    expect(installed.logsDir).toBe(join(userData, "logs"));
    await installed.dispose();
    const file = (await readdir(installed.logsDir))[0]!;
    const lines = (await readFile(join(installed.logsDir, file), "utf8"))
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    expect(lines[0]).toMatchObject({ event: "app.started", fields: { appVersion: "1.2.3" } });
  });
});
