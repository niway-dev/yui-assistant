/**
 * The PostHog log sink (spec 2026-09-12 §3, ADR-0013 block B): this app's
 * first outbound network destination that is not a model provider, so it is
 * fenced by four gates. Three of them live here, checked on every record, in
 * this order:
 *
 * 1. (Checked by the caller, not here — the sink only exists when a build
 *    carries a key.)
 * 2. `getTelemetryEnabled()` false -> drop. Read fresh on every record, never
 *    cached, so switching it off stops the very next one.
 * 3. `isConfidentialSessionActive()` true -> drop, whatever the level.
 * 4. Level is `warn`/`error`, or the event is in `TELEMETRY_EVENT_ALLOWLIST`
 *    -> send. Everything else, including every `debug` and every
 *    non-allowlisted `info`, never leaves.
 *
 * Records reaching this sink have already been redacted by `redactFields` in
 * `redact.ts` (a string field not in `SAFE_STRING_KEYS` is already a length)
 * — this module never re-redacts and never adds keys to that allowlist.
 */
import { PostHog } from "posthog-node";
import type { LogRecord } from "@shared/types/log";
import type { LogSink } from "./log";

/**
 * Deliberately short: a new log line cannot start shipping to the cloud by
 * accident just by existing. Extending this list is a conscious decision,
 * not a side effect of adding a `log()` call somewhere.
 */
export const TELEMETRY_EVENT_ALLOWLIST: ReadonlySet<string> = new Set([
  "app.started",
  "ask.finished",
  "ask.timeout",
  "explain.finished",
  "recap.finished",
]);

export interface TelemetryClient {
  capture(input: { distinctId: string; event: string; properties: Record<string, unknown> }): void;
  captureException(error: Error, distinctId: string, properties: Record<string, unknown>): void;
  shutdown(timeoutMs: number): Promise<void>;
}

export interface PostHogSinkOptions {
  client: TelemetryClient;
  getTelemetryEnabled: () => boolean;
  getDeviceId: () => string;
  isConfidentialSessionActive: () => boolean;
  appVersion: string;
  platform: string;
}

export interface PostHogSink extends LogSink {
  dispose(): Promise<void>;
}

function shouldSend(record: LogRecord): boolean {
  if (record.level === "warn" || record.level === "error") return true;
  // `debug` never leaves, even for an event name that happens to be
  // allowlisted — the allowlist only ever widens what an `info` record can
  // send, never a `debug` one.
  if (record.level === "debug") return false;
  return TELEMETRY_EVENT_ALLOWLIST.has(record.event);
}

function toProperties(
  record: LogRecord,
  options: Pick<PostHogSinkOptions, "appVersion" | "platform">,
): Record<string, unknown> {
  const { profileSlug: _profileSlug, ...rest } = record.fields ?? {};
  return {
    ...rest,
    product: "invisible-assistant",
    surface: "desktop",
    appVersion: options.appVersion,
    platform: options.platform,
    level: record.level,
    origin: record.origin,
  };
}

export function createPostHogSink(options: PostHogSinkOptions): PostHogSink {
  return {
    name: "posthog",
    write(record: LogRecord): void {
      if (!options.getTelemetryEnabled()) return;
      if (options.isConfidentialSessionActive()) return;
      if (!shouldSend(record)) return;

      const distinctId = options.getDeviceId();
      const properties = toProperties(record, options);

      try {
        if (record.err) {
          const error = new Error(record.err.message);
          if (record.err.name) error.name = record.err.name;
          if (record.err.stack) error.stack = record.err.stack;
          options.client.captureException(error, distinctId, properties);
        } else {
          options.client.capture({ distinctId, event: record.event, properties });
        }
      } catch {
        // A broken telemetry client is not the caller's problem, and
        // reporting it through `log()` would recurse through this sink.
      }
    },
    async dispose(): Promise<void> {
      try {
        await options.client.shutdown(2_000);
      } catch {
        // A slow or unreachable network must never hold the app open.
      }
    },
  };
}

/**
 * The only place `posthog-node` is imported; no test calls this — every sink
 * test drives a recording fake `TelemetryClient` instead, so no test ever
 * opens a socket. `flushAt: 1` and `flushInterval: 0` mean every `capture`
 * call is sent immediately rather than batched, matching the sink's own
 * fire-and-forget shape.
 */
export function createPostHogClient(key: string, host: string): TelemetryClient {
  const client = new PostHog(key, { host, flushAt: 1, flushInterval: 0 });
  return {
    capture(input) {
      client.capture(input);
    },
    captureException(error, distinctId, properties) {
      client.captureException(error, distinctId, properties);
    },
    shutdown(timeoutMs) {
      return client.shutdown(timeoutMs);
    },
  };
}
