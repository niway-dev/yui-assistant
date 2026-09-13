/**
 * The PostHog log sink (spec 2026-09-12 §3, ADR-0013 block B): this app's
 * first outbound network destination that is not a model provider, so it is
 * fenced by four gates. Three of them live here, checked on every record, in
 * this order:
 *
 * 1. (Checked by the caller, not here — the sink only exists when a build
 *    carries a key.)
 * 2. Level is `warn`/`error`, or the event is in `TELEMETRY_EVENT_ALLOWLIST`
 *    -> send. Everything else, including every `debug` and every
 *    non-allowlisted `info`, never leaves. Checked first because it is a pure
 *    in-memory test — cheaper than the two gates below — and it never
 *    changes the outcome to check it first: all three gates are ANDed
 *    together, so this only avoids reading settings/tracker state for a
 *    record the level/allowlist test would have dropped anyway.
 * 3. `getTelemetryEnabled()` false -> drop. Read fresh on every record, never
 *    cached, so switching it off stops the very next one.
 * 4. `isConfidentialSessionActive()` true -> drop, whatever the level.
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
 * Matches one V8 stack frame line, in either shape:
 *   at <fn> (<location>)
 *   at <location>
 * anchored at both ends of the (already-trimmed) line. `fn` is restricted to
 * identifier-like characters — word characters, `$`, `.`, `<`, `>`, `[`, `]`
 * and spaces (the last so `new Foo`, `async bar`, and `Object.<anonymous>
 * [as baz]` still match) — rather than merely "anything but parens". That
 * both keeps a directory segment containing `(...)` inside the location from
 * being mistaken for part of the function name (see the "parentheses in a
 * directory" test) and rejects a free-text line that happens to start with
 * `at ... (` but carries punctuation (commas, quotes, colons) no real V8
 * function name contains. A line that merely starts with `at ` as free text
 * (e.g. a later line of a multi-line error message) still has to satisfy
 * this whole shape, including the strict location check below, or it is
 * rejected outright rather than leaked.
 */
const FRAME_RE = /^at (?:((?:new |async )?[\w$.<>[\] ]+) \((.+)\)|(.+))$/;

/**
 * A frame's location is only ever a real position (`<path>:<line>:<col>`)
 * or one of V8's two placeholders (`native`, `<anonymous>`). Anything else
 * — free text, or the nested `eval at <fn> (<location>), <location>` shape
 * V8 emits for eval'd code — fails this check, so it is dropped (or, for
 * eval, collapsed no further than its outer basename) rather than guessed
 * at.
 */
const LOCATION_RE = /^(?:native|<anonymous>|(.+):(\d+):(\d+))$/;

/**
 * Collapses one frame's path to its basename: strips a `file://` prefix,
 * then keeps only the text after the LAST `/` or `\`. Taking the *last*
 * separator — rather than stripping directory-looking tokens one at a time
 * — is what keeps a space or a `(...)` inside a directory name from
 * surviving: whatever such a segment contains, it sits before the final
 * separator and is discarded whole.
 */
function basename(path: string): string {
  const withoutScheme = path.replace(/^file:\/\//, "");
  const lastSlash = withoutScheme.lastIndexOf("/");
  const lastBackslash = withoutScheme.lastIndexOf("\\");
  const lastSep = Math.max(lastSlash, lastBackslash);
  return lastSep === -1 ? withoutScheme : withoutScheme.slice(lastSep + 1);
}

/**
 * Reduces a raw V8 stack to its frame lines only, with every file path
 * collapsed to a basename — pure and exported so it can be tested directly.
 *
 * Line 0 is not dropped unconditionally: a stack that happens to start
 * straight in on a real frame (no `Name: message` header) keeps it. What
 * gets a line dropped is failing the strict frame shape above — which is
 * also what drops an ordinary `Name: message` header line, and any other
 * line, including one that merely starts with `at `, that is not really a
 * frame. An unparseable stack sends no stack at all rather than falling
 * back to raw text.
 */
export function sanitizeStack(stack: string): string | undefined {
  const frames = stack
    .split("\n")
    .map((line) => line.trim())
    .map((line): string | undefined => {
      const frameMatch = FRAME_RE.exec(line);
      if (!frameMatch) return undefined;
      const [, fn, locationWithFn, locationBare] = frameMatch;
      const location = locationWithFn ?? locationBare ?? "";
      const locationMatch = LOCATION_RE.exec(location);
      if (!locationMatch) return undefined;
      const [, path, lineNo, col] = locationMatch;
      // `fn`, when present, is a code identifier from our own bundle (a
      // function or class name), never user data — it is kept verbatim.
      const cleanLocation = path ? `${basename(path)}:${lineNo}:${col}` : location;
      return fn ? `at ${fn} (${cleanLocation})` : `at ${cleanLocation}`;
    })
    .filter((line): line is string => line !== undefined);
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
    // PostHog builds a person profile per distinctId unless told not to —
    // the deviceId used as distinctId here must never accrue one. See spec
    // §6.
    $process_person_profile: false,
  };
}

export function createPostHogSink(options: PostHogSinkOptions): PostHogSink {
  return {
    name: "posthog",
    write(record: LogRecord): void {
      // Cheapest check first (see the module doc comment above): a
      // non-allowlisted `info` or any `debug` record is dropped before ever
      // reading telemetry settings or asking the confidential tracker.
      if (!shouldSend(record)) return;
      if (!options.getTelemetryEnabled()) return;
      if (options.isConfidentialSessionActive()) return;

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
  const client = new PostHog(key, {
    host,
    flushAt: 1,
    flushInterval: 0,
    fetchRetryCount: 0,
    // Defensive, not load-bearing: `disableGeoip` already defaults to
    // `true` in posthog-node, but spelling it out here means this file
    // stays correct even if that default ever changes upstream. See spec
    // §6: no event carries the sending machine's IP-derived geolocation.
    disableGeoip: true,
  });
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
