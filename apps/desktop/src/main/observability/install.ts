/**
 * Wires the logging module into the app's boot sequence (spec 2026-09-12
 * §3.3, ADR-0013). This is the only place `setLogLevel`, `registerSink` and
 * the file sink are wired together — call `installLogging` once, at the top
 * of `bootstrap()`, so everything logged after it lands in the same file.
 */
import { join } from "node:path";
import { isLogLevel, type LogLevel } from "@shared/types/log";
import { createFileSink, pruneOldLogs, LOG_RETENTION_DAYS } from "./file-sink";
import { log, registerSink, setLogLevel, type LogSink } from "./log";

export interface InstalledLogging {
  logsDir: string;
  dispose(): Promise<void>;
}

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

export function installLogging(options: {
  userData: string;
  isDev: boolean;
  env?: NodeJS.ProcessEnv;
  appVersion: string;
}): InstalledLogging {
  const env = options.env ?? process.env;
  setLogLevel(resolveLogLevel(env, options.isDev));

  if (options.isDev) registerSink(consoleSink);

  const logsDir = join(options.userData, "logs");
  const fileSink = createFileSink(logsDir);
  registerSink(fileSink);

  // Best-effort and detached: pruning must never delay or block boot.
  void pruneOldLogs(logsDir, LOG_RETENTION_DAYS);

  log("info", "app.started", {
    appVersion: options.appVersion,
    platform: process.platform,
    arch: process.arch,
    electron: process.versions.electron,
  });

  return {
    logsDir,
    dispose: () => fileSink.dispose(),
  };
}
