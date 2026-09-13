import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { App } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearSinks, log, registerSink, setLogLevel, type LogSink } from "./log";
import type { TelemetryClient } from "./posthog-sink";
import {
  BEFORE_QUIT_FLUSH_TIMEOUT_MS,
  BEFORE_QUIT_FLUSH_TIMEOUT_WITH_TELEMETRY_MS,
  installLogging,
  resetLoggingForTests,
  resolveLogLevel,
} from "./install";

/** A recording `TelemetryClient` double — every real send is stubbed out. */
function fakeTelemetryClient(): TelemetryClient & { captures: unknown[] } {
  const captures: unknown[] = [];
  return {
    captures,
    capture(input) {
      captures.push(input);
    },
    captureException(_error, _distinctId, properties) {
      captures.push(properties);
    },
    async shutdown() {},
  };
}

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

  describe("telemetry", () => {
    it("registers no PostHog sink when the telemetry option is absent", async () => {
      const userData = await mkdtemp(join(tmpdir(), "userdata-"));
      dirsToClean.push(userData);
      const installed = installLogging({
        userData,
        isDev: false,
        env: {},
        appVersion: "1.2.3",
        app: fakeApp(),
      });

      // If `installLogging` had already claimed the "posthog" name, this
      // registration would be silently dropped by `registerSink`'s own
      // by-name dedup and the fake below would never see the record.
      const fakeReceived: unknown[] = [];
      const fakeSink: LogSink = { name: "posthog", write: (record) => fakeReceived.push(record) };
      registerSink(fakeSink);

      log("warn", "something.happened");
      expect(fakeReceived).toHaveLength(1);

      await installed.dispose();
    });

    it("registers exactly one PostHog sink when telemetry is present, and a second installLogging call still leaves exactly one", async () => {
      const userData = await mkdtemp(join(tmpdir(), "userdata-"));
      dirsToClean.push(userData);
      const client = fakeTelemetryClient();
      const telemetry = {
        client,
        getTelemetryEnabled: () => true,
        getDeviceId: () => "11111111-1111-4111-8111-111111111111",
        isConfidentialSessionActive: () => false,
      };

      const first = installLogging({
        userData,
        isDev: false,
        env: {},
        appVersion: "1.2.3",
        app: fakeApp(),
        telemetry,
      });
      // `installLogging` itself logs the allowlisted "app.started" event, so
      // one capture already exists before this test logs anything.
      expect(client.captures).toHaveLength(1);
      log("warn", "first.warning");
      expect(client.captures).toHaveLength(2);

      // A second `installLogging` call (macOS `activate` re-running
      // `bootstrap()`) must not double the sink — it must not add another
      // "app.started" capture, and one more `log()` call must produce
      // exactly one more capture, not two.
      installLogging({
        userData,
        isDev: false,
        env: {},
        appVersion: "1.2.3",
        app: fakeApp(),
        telemetry,
      });
      expect(client.captures).toHaveLength(2);
      log("warn", "second.warning");
      expect(client.captures).toHaveLength(3);

      await first.dispose();
    });

    it("joins the PostHog sink's dispose to the bounded before-quit flush", async () => {
      const userData = await mkdtemp(join(tmpdir(), "userdata-"));
      dirsToClean.push(userData);
      const client = fakeTelemetryClient();
      let shutdownCalledWith: number | undefined;
      client.shutdown = async (timeoutMs: number) => {
        shutdownCalledWith = timeoutMs;
      };
      const app = fakeApp();
      const installed = installLogging({
        userData,
        isDev: false,
        env: {},
        appVersion: "1.2.3",
        app,
        telemetry: {
          client,
          getTelemetryEnabled: () => true,
          getDeviceId: () => "11111111-1111-4111-8111-111111111111",
          isConfidentialSessionActive: () => false,
        },
      });

      const event = { preventDefault: vi.fn() };
      app.emitBeforeQuit(event);
      await vi.waitFor(() => expect(app.quit).toHaveBeenCalledOnce());

      expect(shutdownCalledWith).toBe(2_000);
      void installed;
    });

    it("bounds before-quit at the longer telemetry timeout, not the file-sink-only one, when the flush never settles", async () => {
      const userData = await mkdtemp(join(tmpdir(), "userdata-"));
      dirsToClean.push(userData);
      const client = fakeTelemetryClient();
      const app = fakeApp();
      const installed = installLogging({
        userData,
        isDev: false,
        env: {},
        appVersion: "1.2.3",
        app,
        telemetry: {
          client,
          getTelemetryEnabled: () => true,
          getDeviceId: () => "11111111-1111-4111-8111-111111111111",
          isConfidentialSessionActive: () => false,
        },
      });
      // A flush that never settles (e.g. PostHog's own shutdown hanging)
      // must still be given the full telemetry-aware bound, not the shorter
      // file-sink-only one — otherwise the 2-second PostHog shutdown cap
      // (spec §6.4) would routinely get cut off early.
      vi.spyOn(installed, "dispose").mockReturnValue(new Promise(() => {}));

      const event = { preventDefault: vi.fn() };
      app.emitBeforeQuit(event);

      // Still short of the file-sink-only bound this build no longer uses.
      await new Promise((resolve) => setTimeout(resolve, BEFORE_QUIT_FLUSH_TIMEOUT_MS + 200));
      expect(app.quit).not.toHaveBeenCalled();

      await vi.waitFor(() => expect(app.quit).toHaveBeenCalledOnce(), {
        timeout: BEFORE_QUIT_FLUSH_TIMEOUT_WITH_TELEMETRY_MS + 500,
      });
    });
  });
});
