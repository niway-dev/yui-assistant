import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { App } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearSinks, log, setLogLevel } from "./log";
import {
  BEFORE_QUIT_FLUSH_TIMEOUT_MS,
  installLogging,
  resetLoggingForTests,
  resolveLogLevel,
} from "./install";

const dirsToClean: string[] = [];

/** A `Pick<App, "on" | "quit">` double — real `App` needs Electron, which `install.test.ts` runs without. */
function fakeApp(): Pick<App, "on" | "quit"> & {
  emitBeforeQuit(event: { preventDefault: () => void }): void;
} {
  const handlers = new Map<string, (...args: never[]) => void>();
  return {
    on: vi.fn((channel: string, handler: (...args: never[]) => void) => {
      handlers.set(channel, handler);
    }) as unknown as Pick<App, "on">["on"],
    quit: vi.fn(),
    emitBeforeQuit(event: { preventDefault: () => void }) {
      const handler = handlers.get("before-quit");
      handler?.(event as never);
    },
  };
}

beforeEach(() => {
  resetLoggingForTests();
});

afterEach(async () => {
  resetLoggingForTests();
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
    const installed = installLogging({
      userData,
      isDev: false,
      env: {},
      appVersion: "1.2.3",
      app: fakeApp(),
    });
    expect(installed.logsDir).toBe(join(userData, "logs"));
    await installed.dispose();
    const file = (await readdir(installed.logsDir))[0]!;
    const lines = (await readFile(join(installed.logsDir, file), "utf8"))
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    expect(lines[0]).toMatchObject({ event: "app.started", fields: { appVersion: "1.2.3" } });
  });

  it("is idempotent across a second call (macOS activate re-running bootstrap): one file sink, one app.started, no duplicate lines", async () => {
    const userData = await mkdtemp(join(tmpdir(), "userdata-"));
    dirsToClean.push(userData);

    const first = installLogging({
      userData,
      isDev: false,
      env: {},
      appVersion: "1.2.3",
      app: fakeApp(),
    });
    const second = installLogging({
      userData,
      isDev: false,
      env: {},
      appVersion: "1.2.3",
      app: fakeApp(),
    });

    expect(second).toBe(first);

    // A marker record written after the second call would land in the file
    // twice if `installLogging` had registered a second, independent file
    // sink — assert it lands exactly once.
    log("info", "marker.after-second-install");
    await first.dispose();

    const file = (await readdir(first.logsDir))[0]!;
    const lines = (await readFile(join(first.logsDir, file), "utf8"))
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));

    const startedLines = lines.filter((l) => l.event === "app.started");
    const activatedLines = lines.filter((l) => l.event === "app.activated");
    const markerLines = lines.filter((l) => l.event === "marker.after-second-install");

    expect(startedLines).toHaveLength(1);
    expect(activatedLines).toHaveLength(1);
    expect(markerLines).toHaveLength(1);
  });

  it("does not grow process's uncaughtException listener count on a second call", async () => {
    const userData = await mkdtemp(join(tmpdir(), "userdata-"));
    dirsToClean.push(userData);
    const before = process.listenerCount("uncaughtException");

    const first = installLogging({
      userData,
      isDev: false,
      env: {},
      appVersion: "1.2.3",
      app: fakeApp(),
    });
    const afterFirst = process.listenerCount("uncaughtException");
    installLogging({ userData, isDev: false, env: {}, appVersion: "1.2.3", app: fakeApp() });
    const afterSecond = process.listenerCount("uncaughtException");

    expect(afterFirst).toBe(before + 1);
    expect(afterSecond).toBe(afterFirst);

    await first.dispose();
  });

  describe("before-quit", () => {
    it("prevents the default quit, awaits the flush, and only then quits", async () => {
      const userData = await mkdtemp(join(tmpdir(), "userdata-"));
      dirsToClean.push(userData);
      const app = fakeApp();
      const installed = installLogging({
        userData,
        isDev: false,
        env: {},
        appVersion: "1.2.3",
        app,
      });
      const disposeSpy = vi.spyOn(installed, "dispose");

      const event = { preventDefault: vi.fn() };
      app.emitBeforeQuit(event);
      expect(event.preventDefault).toHaveBeenCalledOnce();
      expect(app.quit).not.toHaveBeenCalled();

      await vi.waitFor(() => expect(app.quit).toHaveBeenCalledOnce());
      expect(disposeSpy).toHaveBeenCalledOnce();
    });

    // Regression: SIGINT/SIGTERM (Ctrl+C on `bun run dev`) reach Electron's
    // native `Browser::Quit()`, which emits `before-quit` and only then
    // records whether it was prevented. An empty log queue makes the flush
    // settle in microtasks, and those drain inside that emit — a re-quit from
    // a microtask ran nested, and the outer call then overwrote its
    // `is_quitting_ = true` with `false`, leaving the app windowless but alive.
    it("re-quits on a later event-loop turn, never from a microtask, even when the flush settles at once", async () => {
      const userData = await mkdtemp(join(tmpdir(), "userdata-"));
      dirsToClean.push(userData);
      const app = fakeApp();
      const installed = installLogging({
        userData,
        isDev: false,
        env: {},
        appVersion: "1.2.3",
        app,
      });
      vi.spyOn(installed, "dispose").mockResolvedValue();

      app.emitBeforeQuit({ preventDefault: vi.fn() });
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
      expect(app.quit).not.toHaveBeenCalled();

      await new Promise((resolve) => setImmediate(resolve));
      expect(app.quit).toHaveBeenCalledOnce();
    });

    it("still quits within the bound when the flush never settles", async () => {
      const userData = await mkdtemp(join(tmpdir(), "userdata-"));
      dirsToClean.push(userData);
      const app = fakeApp();
      const installed = installLogging({
        userData,
        isDev: false,
        env: {},
        appVersion: "1.2.3",
        app,
      });
      vi.spyOn(installed, "dispose").mockReturnValue(new Promise(() => {}));

      const event = { preventDefault: vi.fn() };
      app.emitBeforeQuit(event);

      await vi.waitFor(() => expect(app.quit).toHaveBeenCalledOnce(), {
        timeout: BEFORE_QUIT_FLUSH_TIMEOUT_MS + 500,
      });
    });
  });
});
