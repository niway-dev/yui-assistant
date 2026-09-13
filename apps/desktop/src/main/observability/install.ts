/**
 * Wires the logging module into the app's boot sequence (spec 2026-09-12
 * §3.3, ADR-0013). This is the only place `setLogLevel`, `registerSink` and
 * the file sink are wired together — call `installLogging` once, at the top
 * of `bootstrap()`, so everything logged after it lands in the same file.
 *
 * `bootstrap()` itself is not once-only: `app.on("activate")` re-runs it
 * whenever every window has been closed (an ordinary macOS path — close all
 * windows, click the Dock icon). `installLogging` guards its own one-time
 * work with a module-level flag so a second `bootstrap()` reuses the first
 * installation instead of doubling every sink, timer and listener it owns.
 */
import { join } from "node:path";
import type { App } from "electron";
import { isLogLevel, type LogLevel } from "@shared/types/log";
import { createFileSink, pruneOldLogs, LOG_RETENTION_DAYS } from "./file-sink";
import { log, logError, registerSink, setLogLevel, type LogSink } from "./log";
import { createPostHogSink, type TelemetryClient } from "./posthog-sink";

/**
 * The fourth gate (spec §6.2, #1) lives entirely at the call site: this sink
 * is constructed at all only when a build carries a key. Everything it needs
 * beyond that — `client`, the other three gates as functions read fresh on
 * every record — arrives here as plain data so `install.test.ts` never talks
 * to a real PostHog client.
 */
export interface TelemetryOptions {
  client: TelemetryClient;
  getTelemetryEnabled: () => boolean;
  getDeviceId: () => string;
  isConfidentialSessionActive: () => boolean;
}

export interface InstalledLogging {
  logsDir: string;
  dispose(): Promise<void>;
}

/** Bounds how long `before-quit` waits on the flush before quitting anyway — a slow or full disk must never hang the app on the way out. Used when no telemetry sink is installed, so there is only the file sink's own write queue to wait on. */
export const BEFORE_QUIT_FLUSH_TIMEOUT_MS = 1000;

/**
 * Bound used instead of `BEFORE_QUIT_FLUSH_TIMEOUT_MS` once a telemetry sink
 * is installed: `posthog-sink.ts`'s `dispose()` caps `client.shutdown()` at
 * 2 seconds (spec §6.4), so the file-sink-only bound above would cut that
 * flush off before it ever gets its full window. 500ms of headroom above the
 * 2s PostHog cap for the file sink's own (normally much shorter) flush to
 * finish alongside it.
 */
export const BEFORE_QUIT_FLUSH_TIMEOUT_WITH_TELEMETRY_MS = 2500;

/** `OVERLAY_LOG_LEVEL` wins when it names a real level; otherwise dev is `debug`, production is `info`. */
export function resolveLogLevel(env: NodeJS.ProcessEnv, isDev: boolean): LogLevel {
  const fromEnv = env["OVERLAY_LOG_LEVEL"];
  if (isLogLevel(fromEnv)) return fromEnv;
  return isDev ? "debug" : "info";
}

const consoleSink: LogSink = {
  name: "console",
  write(record) {
    // eslint-disable-next-line no-console
    console.log(JSON.stringify(record));
  },
};

/** The one installation for this process's lifetime — `null` until `installLogging` first runs. */
let installed: InstalledLogging | null = null;

/** The two process-level handlers `installLogging` registers exactly once — kept so `resetLoggingForTests` can remove them and leave `process`'s listener count exactly as it found it. */
let uncaughtExceptionHandler: ((error: Error) => void) | null = null;
let unhandledRejectionHandler: ((reason: unknown) => void) | null = null;

export function installLogging(options: {
  userData: string;
  isDev: boolean;
  env?: NodeJS.ProcessEnv;
  appVersion: string;
  /**
   * Takes the real `app` (or a test double with the same two methods) as a
   * dependency rather than importing `electron` here: `install.test.ts` runs
   * under plain Node, and every other subsystem in `src/main` that needs
   * `app` takes it the same way rather than each module importing Electron
   * for itself.
   */
  app: Pick<App, "on" | "quit">;
  /** Absent unless a build carries a PostHog key (spec §6.2, gate 1) — see `index.ts`. */
  telemetry?: TelemetryOptions;
}): InstalledLogging {
  if (installed) {
    // Visible in the file rather than silently doubling every sink, timer
    // and process-level listener the first installation already owns.
    log("info", "app.activated");
    return installed;
  }

  const env = options.env ?? process.env;
  setLogLevel(resolveLogLevel(env, options.isDev));

  if (options.isDev) registerSink(consoleSink);

  const logsDir = join(options.userData, "logs");
  const fileSink = createFileSink(logsDir);
  registerSink(fileSink);

  // Best-effort and detached: pruning must never delay or block boot.
  void pruneOldLogs(logsDir, LOG_RETENTION_DAYS);

  // Registered behind the same `if (installed)` early return every other
  // sink here already is, so a second `installLogging` call (macOS
  // `activate`) never constructs a second client or a second sink —
  // `registerSink`'s own by-name dedup is a second line of defence, not the
  // only one.
  const postHogSink = options.telemetry
    ? createPostHogSink({
        client: options.telemetry.client,
        getTelemetryEnabled: options.telemetry.getTelemetryEnabled,
        getDeviceId: options.telemetry.getDeviceId,
        isConfidentialSessionActive: options.telemetry.isConfidentialSessionActive,
        appVersion: options.appVersion,
        platform: process.platform,
      })
    : null;
  if (postHogSink) registerSink(postHogSink);

  log("info", "app.started", {
    appVersion: options.appVersion,
    platform: process.platform,
    arch: process.arch,
    electron: process.versions.electron,
  });

  uncaughtExceptionHandler = (error) => logError("process:uncaughtException", error);
  unhandledRejectionHandler = (reason) => logError("process:unhandledRejection", reason);
  process.on("uncaughtException", uncaughtExceptionHandler);
  process.on("unhandledRejection", unhandledRejectionHandler);

  installed = {
    logsDir,
    dispose: async () => {
      // Both flushes are bounded on their own (the file sink's write queue,
      // the PostHog client's 2-second shutdown cap in `posthog-sink.ts`), so
      // running them together adds no new way for `before-quit` to hang.
      await Promise.all([fileSink.dispose(), postHogSink?.dispose() ?? Promise.resolve()]);
    },
  };

  // `before-quit` cannot itself await a promise, so the naive `void
  // dispose()` this replaced never gave the file sink a chance to flush —
  // up to two seconds of the most diagnostic records there are (the ones
  // written immediately before a crash or a quit) were lost. Instead: the
  // first pass through this handler prevents the default quit, awaits the
  // flush (bounded, so a slow or full disk can never hang the app), and
  // then calls `app.quit()` itself; the re-entry flag lets that second
  // `quit()` pass through the handler as an ordinary, un-prevented quit.
  let quitting = false;
  const flushTimeoutMs = postHogSink
    ? BEFORE_QUIT_FLUSH_TIMEOUT_WITH_TELEMETRY_MS
    : BEFORE_QUIT_FLUSH_TIMEOUT_MS;
  options.app.on("before-quit", (event) => {
    if (quitting) return;
    quitting = true;
    event.preventDefault();
    const bound = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, flushTimeoutMs);
      timer.unref?.();
    });
    void Promise.race([installed?.dispose() ?? Promise.resolve(), bound]).then(() => {
      options.app.quit();
    });
  });

  return installed;
}

/** Test-only: clears the module-level installation and removes the process-level handlers it added, so each test gets a fresh one and `process`'s listener count is left exactly as it found it. Does not touch `log.ts`'s own sinks/level — callers still need `clearSinks()`/`setLogLevel()` for that. */
export function resetLoggingForTests(): void {
  installed = null;
  if (uncaughtExceptionHandler)
    process.removeListener("uncaughtException", uncaughtExceptionHandler);
  if (unhandledRejectionHandler)
    process.removeListener("unhandledRejection", unhandledRejectionHandler);
  uncaughtExceptionHandler = null;
  unhandledRejectionHandler = null;
}
