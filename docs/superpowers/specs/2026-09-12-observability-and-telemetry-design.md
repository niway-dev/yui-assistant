# Observability: a hung Ask, a structured log, and opt-in telemetry — specification

> **Status, 2026-09-12: contracts frozen for implementation. Nothing here is
> implemented.** Two delivery blocks: **A** (the hang, the log function, the Ask
> lifecycle, token usage) and **B** (PostHog sink, opt-in toggle, crash
> reporting). Block A is what makes a failure survivable and diagnosable; block
> B is what makes it visible in production.
>
> Reusable knowledge lives in the hub and is NOT restated here:
> [architecture/observability.md](https://github.com/csdev19/general-knowledge/blob/main/architecture/observability.md)
> (structured `logError`, the `fn` naming convention, the layer model) and
> [desktop/analytics-and-flags.md](https://github.com/csdev19/general-knowledge/blob/main/desktop/analytics-and-flags.md)
> (PostHog in Electron, device identity, the two-channel error rule, the
> privacy posture). This document records only this product's application of
> them, and every place it deliberately deviates.

## 1. The incident this comes from

On 2026-09-11 at 21:58:02 local, an **Analyze screen** ran in session
`2026-09-12T02-57-27-006Z-f13d2648` (profile `interview`, `reasoningMode:
gemini`). The composer never stopped loading. Evidence from the session folder:

- `screenshots/screenshot-1789181881810-1aa7695a.png` exists — 1512×982, 599 KB,
  so the capture succeeded.
- `events.jsonl` holds 24 speech events and **no `ask` event at all** — the run
  never reached a terminal event, so nothing was persisted.
- `session.json` shows the session closed at 22:00:55 and its post-session
  digest completed against Gemini at the first attempt. **The API key and the
  network were working two minutes later**, so this was not a credential or
  connectivity failure.

What the code guarantees today, verified by reading it:

| Fact                                                                                                                                                            | Consequence                                                                                                                                        |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ask-session.ts` calls `sendToProvider(providerRequest)` with no signal, though `ProviderPort` accepts one and the Gemini port wires it to an `AbortController` | Nothing can cancel an in-flight request. `askIpc.abortAll()` on session close aborts a controller nobody listens to. Dates to Phase 8 (`62f251e`). |
| No timeout exists in the adapter, the SDK client, or the orchestration                                                                                          | Any stall is permanent by construction.                                                                                                            |
| The composer's Cancel button belongs to the pending-speech decision only                                                                                        | Once a request is away there is no way out of the UI.                                                                                              |
| One `console.warn` in the whole `src/main/ai` tree, and a packaged app has no visible stdout                                                                    | The cause of that hang is unknowable after the fact.                                                                                               |
| `usageMetadata` is never read from the SDK response                                                                                                             | No record of spend anywhere.                                                                                                                       |

The measured payload of that one request was about **2,000 input tokens**
(prompt core ~803, analyze instruction ~73, profile instructions ~90, image
~1,032 by Gemini's tiling), roughly US$0.0006 on `gemini-2.5-flash`. There is
no retry loop anywhere, so a hang cannot become a storm. The cost risk was
negligible; the blindness was not.

## 2. Non-negotiable rules

1. **No content ever leaves the app through a log or a telemetry event.** Not
   transcript text, not a question, not an answer, not profile text, not a
   screenshot, not a file path inside the user's home. Logs carry structural
   facts only: identifiers, counts, byte sizes, durations, model ids, action
   names, error classes, error messages and stacks.
2. **Telemetry is off until the person turns it on.** Default `false`. An
   app that listens to private calls does not phone home by default.
3. **A confidential profile emits no telemetry event at all**, not even a
   structural one. The existing confidential hard stop is about cloud egress;
   telemetry is cloud egress.
4. **Logging never blocks, never throws, and never changes behaviour.** A
   failing sink is swallowed. The Ask path never awaits a write.
5. **The user channel and the developer channel never mix** (hub rule): the
   overlay shows a short, actionable line; the log carries the stack.

## 3. The log function

### 3.1 Shape

`apps/desktop/src/main/observability/log.ts`:

```ts
export type LogLevel = "debug" | "info" | "warn" | "error";
export const LOG_LEVELS: readonly LogLevel[];

/** A structural fact worth recording. `event` is a dotted name; `fields` must contain no content. */
export function log(level: LogLevel, event: string, fields?: LogFields): void;
/** Shorthand for the hub's `logError` convention, with `fn` as the origin tag. */
export function logError(fn: string, error: unknown, fields?: LogFields): void;
/** Starts a timer; the returned function logs `event` with `ms` added. */
export function startTimer(): () => number;

export type LogFields = Record<string, string | number | boolean | null | undefined>;

export interface LogRecord {
  t: string;            // ISO 8601
  level: LogLevel;
  event: string;
  pid: number;
  /** "main" or the renderer surface name that forwarded it. */
  origin: string;
  fields?: LogFields;
  err?: { message: string; stack?: string; name?: string };
}
```

`LogFields` is deliberately flat and primitive-only: a nested object is how a
whole transcript ends up in a log by accident. A value longer than
`MAX_FIELD_CHARS` (200) is truncated with a `…` marker and the field name gains
a `_truncated` sibling set to `true`.

### 3.2 Sinks

`log()` fans out to sinks registered at startup. Three exist:

| Sink    | When            | Behaviour                                                                 |
| ------- | --------------- | ------------------------------------------------------------------------- |
| Console | `is.dev` only   | `console[level]` with the JSON record, so `bun run dev` shows everything. |
| File    | Always          | Appends one JSON line to `<userData>/logs/desktop-<YYYY-MM-DD>.jsonl`.    |
| PostHog | Block B, opt-in | See §6.                                                                   |

The file sink is the one the person hands over for debugging: a single
newline-delimited JSON file per day, greppable and safe to read.

### 3.3 The file sink's cost

- Records go onto a bounded in-memory queue (`MAX_QUEUE = 1_000`). `log()`
  pushes and returns; it never awaits.
- A flush runs on a 2-second timer, on `app.before-quit`, and whenever the
  queue passes 100 records. Each flush is one `appendFile` of the joined lines.
- On overflow the oldest record is dropped and a counter increments; the next
  flush emits one `log.dropped` record with the count. Dropping is visible,
  never silent.
- Rotation: files older than `LOG_RETENTION_DAYS` (7) are deleted at startup. A
  file that passes `MAX_LOG_BYTES` (5 MB) gets a `-2`, `-3` suffix.
- Every sink call is wrapped so a throwing sink cannot break the caller.
- The filename is chosen once per flush, not per record, so a record queued in
  the last couple of seconds before midnight lands in the next day's file.
  Intentional: every record carries its own ISO `t`, so sorting by that always
  reconstructs the true order, and splitting a batch across two files would be
  more code for no diagnostic gain.
- A record that cannot be serialized is skipped and counted on its own, and the
  flush reports `log.serialize_failed` with that count. One malformed record
  never discards the batch around it; the overflow count and this one are
  separate numbers.

### 3.4 Level

`OVERLAY_LOG_LEVEL` from the environment, else `debug` in development and
`info` in production. A record below the active level is dropped before the
fields object is even built, so `debug` logging costs one comparison in prod.

### 3.5 The renderer side

`apps/desktop/src/renderer/src/lib/log.ts` exposes the same `log`/`logError`
signature and forwards over a new `log:record` IPC channel to main, which
stamps `origin` with the calling window's surface and writes it to the same
file. One writer, one file. The preload surface gains `log.record(record)`.

A renderer `ErrorBoundary` wraps each surface and reports through `logError`
with `fn: "ErrorBoundary"`, showing a short fallback instead of a blank window.
`window.onerror` and `unhandledrejection` are forwarded the same way, and main
registers `uncaughtException`/`unhandledRejection` handlers of its own.

### 3.6 Redaction is enforced by an allowlist, not requested

`redactFields(fields, homeDir)` runs inside `log()` before any sink sees a
record. It defaults to deny:

- A string is kept verbatim **only** when its key is in `SAFE_STRING_KEYS` —
  the structural vocabulary this app actually logs (`action`, `mode`,
  `profileSlug`, `reasoningMode`, `model`, `finishReason`, `phase`, `kind`,
  `cause`, `reason`, `decision`, `toolName`, `displayId`, `fn`, `event`,
  `appVersion`, `platform`, `arch`, `electron`, `origin`, `surface`, `file`,
  `level`, `sessionId`, `askId`, `imageRef`). Those values are still scrubbed
  of API keys and home paths, and capped at `MAX_FIELD_CHARS` (200) as a size
  guard.
- Every other string becomes `<key>Chars` carrying its length; the text is
  dropped. A field nobody thought about is logged as a harmless count.
- A value that is not a primitive — an object smuggled through a cast — is
  replaced by `[object]`.

An earlier draft of this spec used the opposite shape, a denylist of
content-ish key names with truncation for everything else. A review proved it
leaked: `{ detail: "<transcript>" }` wrote 200 verbatim characters of a private
conversation, and so did a string stored under a key that already ended in
`Chars`. Truncation is a size guard; it was never redaction. A denylist of
content words cannot be completed, so the default had to flip. The failure
direction now favours privacy: a new structural field that nobody allowlisted
shows up as a count, which is visible and one line to fix, instead of leaking
silently.

**The one residual risk, named rather than implied.** `err.message` and
`err.stack` remain free text, because an error with no text cannot be debugged.
Both are scrubbed of paths and API keys and both are capped
(`MAX_MESSAGE_CHARS` 300, `MAX_STACK_CHARS` 4,000). A provider error that
echoes part of a prompt back in its message would therefore put up to 300
characters of that prompt in a local file. That is accepted: the file never
leaves the machine unless the person sends it, and the alternative — errors
without messages — would defeat the purpose of the whole subsystem.

## 4. The Ask lifecycle

### 4.1 Events

Emitted by `ask-session.ts` and `ask.ipc.ts`. Every one carries `askId`.

| Event               | Level | Fields                                                                                                                                                                                            |
| ------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ask.started`       | info  | `action`, `mode`, `profileSlug`, `confidential`, `reasoningMode`, `model`, `notesTool`, `hasImage`, `imageBytes`, `systemPromptChars`, `userMessageChars`, `transcriptTurns`, `transcriptOmitted` |
| `ask.barrier`       | debug | `pending`, `ms`, `decision`                                                                                                                                                                       |
| `ask.first_chunk`   | info  | `ms` — time to first token, the number that tells a stall from slowness                                                                                                                           |
| `ask.tool_call`     | debug | `toolName`                                                                                                                                                                                        |
| `ask.finished`      | info  | `ms`, `answerChars`, `finishReason`, `inputTokens`, `outputTokens`, `totalTokens`, `cachedTokens`                                                                                                 |
| `ask.failed`        | error | `ms`, `phase`, plus the error                                                                                                                                                                     |
| `ask.timeout`       | error | `ms`, `kind` (`first-chunk` or `overall`)                                                                                                                                                         |
| `ask.cancelled`     | warn  | `ms`, `cause` (`user`, `session-closed`)                                                                                                                                                          |
| `ask.refused`       | warn  | `reason`                                                                                                                                                                                          |
| `capture.failed`    | error | `displayId`, plus the error                                                                                                                                                                       |
| `provider.resolved` | debug | `reasoningMode`, `model`, `notesTool`                                                                                                                                                             |

`profileSlug` is a slug the person chose, not content; it is the one identifier
worth keeping because every question about a bad answer starts with "which
profile". It is excluded from telemetry events (§6), only kept in the local file.

### 4.2 Token usage

`ProviderStreamEvent`'s `done` case gains an optional field:

```ts
| { type: "done"; text: string; finishReason: "stop" | "length"; usage?: ProviderUsage }
export interface ProviderUsage { inputTokens: number; outputTokens: number; totalTokens: number; cachedTokens?: number }
```

Optional, so every existing producer and consumer keeps compiling. The Gemini
adapter reads `usageMetadata` from the last chunk that carries it
(`promptTokenCount`, `candidatesTokenCount`, `totalTokenCount`,
`cachedContentTokenCount`) and passes it through `RUN_FINISHED`;
`gemini-provider.ts` attaches it to its own `done`. A provider that reports
nothing yields `done` with `usage` absent, and the log records the counts as
`null` rather than zero — "not reported" and "zero" are different claims.

This also closes the accounting gap recorded after the first live Gemini test.

## 5. Making a hang impossible

### 5.1 The abort signal reaches the provider

`ask-session.ts` passes its `signal` into `sendToProvider(providerRequest,
signal)`. The same applies to any future provider call. A test asserts the port
received a signal, and a second asserts that aborting it ends the run.

### 5.2 Two deadlines

`apps/desktop/src/main/ai/ask-deadlines.ts`:

```ts
export const ASK_FIRST_CHUNK_TIMEOUT_MS = 20_000;
export const ASK_OVERALL_TIMEOUT_MS = 120_000;
```

`runAsk` races the provider stream against both. On expiry it aborts its own
controller (which now genuinely cancels the request), logs `ask.timeout`, and
yields `{ type: "error", message }` with the user-facing line from i18n. The
deadlines are constants in one file, not magic numbers at the call site.

Implementation note: the race wraps the async iterator rather than the whole
generator, so a stream that has produced tokens and then stalls is caught by
the overall deadline while a stream that never starts is caught by the first.

### 5.3 Exactly one terminal event

`runAsk` guarantees it yields exactly one of `done`, `error`, `refused` or
`cancelled`. If the provider stream ends without a terminal event, `runAsk`
yields `{ type: "error", message }` naming that as the cause instead of
returning silently. A test drives a port that ends with no terminal event and
asserts the UI-facing stream still terminates.

### 5.4 The person can cancel

A new `ask:cancel` IPC channel takes an `askId` and aborts that run's
controller; `DesktopApi.ask.cancel(askId)` exposes it. The composer shows a
**Cancel** control whenever an ask is streaming, next to the processing line.
Cancelling yields `cancelled`, writes no durable event, and logs
`ask.cancelled` with `cause: "user"`.

### 5.5 The renderer cannot be left streaming

`use-ask.ts` treats any terminal event as terminal, and additionally resets to
`error` if the active session disappears while streaming — a session close now
both aborts the run in main and releases the composer.

## 6. Telemetry (block B)

### 6.1 Shape, and how it deviates from the hub

The hub's desktop pattern is renderer-primary (`posthog-js` for flags and
autocapture) with main as a sink. **This product uses main only**, with
`posthog-node`:

- It needs no feature flags today, which is the main reason the hub's pattern
  puts the SDK in the renderer.
- Three windows would otherwise each own an SDK instance in a product where a
  single audited egress point is worth more than convenience.
- Session replay and DOM/click autocapture are not merely disabled but
  impossible, because the SDK that offers them is never loaded. In an app that
  screenshots the user's display, "cannot" beats "configured not to".

Everything else follows the hub: device identity, the two-channel error rule,
offline no-op, `product`/`surface` super-properties.

### 6.2 Gating, in order

An event reaches PostHog only when all of these hold:

1. A project key was baked at build time. Read as `MAIN_VITE_POSTHOG_KEY`, with
   `MAIN_VITE_POSTHOG_HOST` defaulting to `https://us.i.posthog.com` —
   electron-vite's own `MAIN_VITE_` prefix, which is what it requires to
   expose a variable to the main bundle as `import.meta.env.MAIN_VITE_*`,
   rather than this spec's original `POSTHOG_KEY`/`POSTHOG_HOST` names; this
   keeps the repo's single-`.env` rule without a custom `define`. Only
   `index.ts` reads them — every other module takes the values as parameters
   so tests never touch the environment. Absent → the sink is never
   constructed and the app behaves exactly as it does today.
2. `settings.telemetryEnabled === true`. Default **false**.
3. The record's level is `warn` or `error`, or its event is on
   `TELEMETRY_EVENT_ALLOWLIST` — an explicit list, so a new log line cannot
   start shipping to the cloud by accident.
4. No session is active for a confidential profile.

### 6.3 What a telemetry event carries

`distinctId` is `settings.deviceId`, a UUID minted on first launch and stored
in `AppSettings`; it identifies an installation, never a person. Every event
carries `product: "invisible-assistant"`, `surface: "desktop"`, `appVersion`,
`platform`, and the record's own redacted fields minus `profileSlug`, which
stays local.

Every event and exception carries `$process_person_profile: false` and the
client is constructed with `disableGeoip: true`, so no event ever creates or
updates a PostHog person profile for a `deviceId` and no event carries
IP-derived geolocation; the PostHog project itself should additionally have
"discard client IP" enabled.

**Telemetry carries error structure, never error text.** Errors go through
`captureException`, but the message is dropped and replaced by a structural
label (the record's `fn` when present, otherwise the error's name), and the
stack is reduced to its frame lines with every file path collapsed to its
basename — unconditionally, not only paths under the home directory. The first
line of a V8 stack (`Name: message`) is removed because it carries the message.

This is narrower than the local log on purpose. Section 3.6 accepts free text
in `err.message` and `err.stack` because the log file never leaves the machine
unless the person sends it. A telemetry sink sends automatically, so that
premise does not hold for it, and the acceptance does not carry over. PostHog
needs an error's name, origin and frames to group and count it; the reason for
it stays in the file the person chooses to share.

### 6.4 Cost and shutdown

The client keeps no queue and does not retry: `flushAt: 1`,
`flushInterval: 0` and `fetchRetryCount: 0`. `posthog-node` batches and retries
by default — its sender makes four attempts with exponential backoff over
roughly half a minute — and it offers no way to discard a pending batch or an
in-flight retry. Either would keep sending after telemetry is switched off, so
withdrawing consent would not mean that nothing further leaves. At this volume
batching buys nothing, and an event lost to a transient network failure is the
correct outcome for optional telemetry.

The sink shuts the client down on `before-quit` with a 2-second cap so a slow
network cannot delay app exit. Send failures are swallowed and never surfaced
to the person.

### 6.5 Settings

`AppSettings` gains `telemetryEnabled: boolean` (default `false`) and
`deviceId: string`. A Settings row explains in one sentence what is sent and
what never is, and links nothing — the sentence has to be true on its own.

## 7. Acceptance

- A port that never yields anything terminates the ask within the first-chunk
  deadline, logs `ask.timeout`, and releases the composer.
- A port that yields tokens then stalls terminates within the overall deadline.
- Aborting mid-stream reaches the provider: a fake port records the signal and
  observes its abort.
- Cancel from the composer ends the run, writes no durable event, logs `cause: "user"`.
- Closing the session mid-ask ends the run with `cause: "session-closed"`.
- A completed ask logs `ask.started`, `ask.first_chunk` and `ask.finished` with
  token counts when the provider reports them and `null` when it does not.
- `redactFields` strips a transcript passed by a careless call site, replaces a
  home path with its basename, and hides an API-key-shaped value; each has a test.
- The file sink writes valid JSON lines, rotates by day, drops under pressure
  with a visible counter, and never throws into its caller.
- With no PostHog key, nothing is constructed and no network call is attempted.
- With a key but `telemetryEnabled: false`, nothing is sent.
- With telemetry on and a confidential session active, nothing is sent.

## 8. Out of scope

Feature flags, session replay, a remote log upload button, crash minidumps,
per-event sampling, and any dashboard work. Sampling is deliberately absent:
the event volume here is a handful per ask, not per frame.
