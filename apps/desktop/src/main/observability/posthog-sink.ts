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
 *
 * `err.message` and `err.stack` are the one exception: `log()` deliberately
 * leaves them as free text (scrubbed only of API keys and home-directory
 * paths, capped in length) on the premise, from ADR-0013, that the log file
 * never leaves the machine unless the person sends it. That premise does not
 * hold once a record crosses the network to PostHog, so this sink never
 * forwards that free text: it sends error *structure* only — a structural
 * label in place of the message, the error name, and a stack reduced to its
 * frame lines with every file path collapsed to its basename. See
 * `sanitizeStack` below.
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

/**
 * Matches one path-like token in a stack frame — an optional `file://`
 * prefix, an optional Windows drive letter, any number of `/`- or
 * `\`-separated directory segments, and a final segment (the basename,
 * capture group 1) with an optional trailing `:line:col` (group 2). Handles
 * POSIX paths, Windows paths (drive letter + backslashes) and `file://`
 * URLs uniformly, and collapses every one of them — not only paths under the
 * home directory, unlike `redact.ts`'s scrub, which this sink cannot rely on
 * for telemetry: a path outside the home directory (`/opt/…`, a mounted
 * volume, another user's home) survives that scrub verbatim.
 */
const STACK_LOCATION_RE =
  /(?:file:\/\/)?(?:[A-Za-z]:)?[\\/]?(?:[^\s():\\/]+[\\/])*([^\s():\\/]+)((?::\d+){0,2})/g;

/**
 * Reduces a raw V8 stack to its frame lines only, with every file path
 * collapsed to a basename — pure and exported so it can be tested directly.
 *
 * The first line of a V8 stack is always `Name: message`, which is exactly
 * the free text this sink must never send, so it is dropped unconditionally
 * rather than sanitised. Every remaining line that is not a recognisable
 * `at …` frame is dropped too, rather than passed through — an unparseable
 * stack sends no stack at all rather than falling back to the raw text.
 */
export function sanitizeStack(stack: string): string | undefined {
  const frames = stack
    .split("\n")
    .slice(1)
    .filter((line) => /^\s*at\s/.test(line))
    .map((line) => line.replace(STACK_LOCATION_RE, "$1$2"));
  return frames.length > 0 ? frames.join("\n") : undefined;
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
          const name = record.err.name ?? "Error";
          // The rebuilt error's message is a structural label, never the
          // record's free-text message — the record's `fn` field when
          // present (already an allowlisted, verbatim-kept string per
          // `redact.ts`), otherwise the error's own name.
          const fn = record.fields?.fn;
          const label = typeof fn === "string" && fn.length > 0 ? fn : name;
          const error = new Error(label);
          error.name = name;
          const frames = record.err.stack ? sanitizeStack(record.err.stack) : undefined;
          // Never leave the auto-generated `stack` from `new Error()` above
          // in place: it points at this file's own path and would leak this
          // machine's home directory the same way a raw record's stack
          // would. Replace it with the sanitised frames, or drop it
          // entirely when there are none to send.
          error.stack = frames ? `${name}: ${label}\n${frames}` : undefined;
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
 * opens a socket.
 *
 * - `flushAt: 1` and `flushInterval: 0` — send every `capture` call
 *   immediately rather than batched, matching the sink's own fire-and-forget
 *   shape. Do not remove: a batching default would hold records in memory
 *   past the point the app has already decided, per-record, that they may
 *   be sent.
 * - `fetchRetryCount: 0` — `posthog-node` 5.52.1 otherwise retries a failed
 *   send with exponential backoff (`fetchRetryCount` defaults to 3, i.e.
 *   four attempts, confirmed in the installed
 *   `@posthog/core` source: `types.ts` declares `fetchRetryCount?: number`
 *   and `posthog-core-stateless.ts` defaults it to `3`). Spec §6.4 requires
 *   a send failure to be swallowed and counted, never retried in a loop, and
 *   a record still retrying for up to ~20-30s after telemetry is switched
 *   off would contradict the "withdrawing consent stops the next record"
 *   guarantee. Do not remove: a record now goes out on its first attempt or
 *   is dropped, which is the correct failure mode for optional telemetry.
 */
export function createPostHogClient(key: string, host: string): TelemetryClient {
  const client = new PostHog(key, { host, flushAt: 1, flushInterval: 0, fetchRetryCount: 0 });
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
