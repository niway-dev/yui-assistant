# Observability Block A — the log function, the Ask lifecycle, and no more hangs

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An Ask can no longer hang forever, a person can cancel one, and every run leaves a structured, content-free record on disk that can be handed to a developer.

**Architecture:** One `log(level, event, fields)` in the main process with pluggable sinks (console in dev, a batched JSONL file always). The renderer forwards records over IPC so one process owns one file. `runAsk` passes its abort signal to the provider, races two deadlines, and guarantees exactly one terminal event. Token usage rides on the provider's `done` event.

**Tech Stack:** TypeScript, Bun, Turborepo, Electron 44.1.1, Vitest (`main` project node, `renderer` project jsdom), React, `@invisible-assistant/i18n`.

**Spec:** `docs/superpowers/specs/2026-09-12-observability-and-telemetry-design.md` (sections 3, 4, 5). Decision record: `docs/adr/0013-observability-and-opt-in-telemetry.md`.

## Global Constraints

- Everything committed is English: code, comments, tests, commit messages. Spanish appears only as product copy in `packages/i18n/messages/es.json`.
- **No content in a log, ever.** No transcript, question, answer, profile body, screenshot bytes, or absolute path under the user's home. Counts, sizes, ids, durations, model names, error messages and stacks only.
- **Logging never blocks, never throws, never changes behaviour.** No `await` on a sink from a request path; every sink call is wrapped so a throwing sink cannot reach its caller.
- Commands: `bun run --cwd apps/desktop test`, `bun run --cwd packages/overlay-core test`, `bun run --cwd packages/i18n test`; then from the repo root `bun run build --filter='@invisible-assistant/*'`, `bun run check-types`, `bun run verify`.
- A new i18n key goes in BOTH `packages/i18n/messages/en.json` and `es.json` (a parity test enforces it), then `bun run build --filter=@invisible-assistant/i18n`.
- A new module in `packages/overlay-core` needs an entry in BOTH blocks of that package's `exports` map.
- Lint `oxlint --deny-warnings`, formatter `oxfmt` (a pre-commit hook runs it on staged files).
- `packages/overlay-core/src/payload.ts` and its tests must not change.
- Never open, read, grep or copy anything under `cheating-daddy-cris/` or `kaipu-record-monorepo/` (ADR-0002).
- One conventional commit per task, ending with the attribution line the dispatch gives you.
- PostHog is **block B**. Do not add the dependency, the settings fields, or any network sink here. Leave the sink registry able to take a third sink and stop.

---

### Task 1: The log record, redaction, and `log()`

**Files:**

- Create: `apps/desktop/src/main/observability/log.ts`
- Create: `apps/desktop/src/main/observability/redact.ts`
- Create: `apps/desktop/src/main/observability/log.test.ts`
- Create: `apps/desktop/src/main/observability/redact.test.ts`
- Create: `apps/desktop/src/shared/types/log.ts`

**Interfaces:**

- Produces:

  ```ts
  // shared/types/log.ts — shared because the renderer forwards records over IPC
  export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;
  export type LogLevel = (typeof LOG_LEVELS)[number];
  export type LogFields = Record<string, string | number | boolean | null | undefined>;
  export interface LogRecord {
    t: string; level: LogLevel; event: string; pid: number; origin: string;
    fields?: LogFields; err?: { message: string; stack?: string; name?: string };
  }
  export function isLogLevel(value: unknown): value is LogLevel;
  export function isLogRecordInput(value: unknown): value is { level: LogLevel; event: string; fields?: LogFields; err?: LogRecord["err"] };

  // observability/redact.ts
  export const MAX_FIELD_CHARS = 200;
  export function redactFields(fields: LogFields | undefined, homeDir: string): LogFields | undefined;
  export function redactMessage(message: string, homeDir: string): string;

  // observability/log.ts
  export interface LogSink { name: string; write(record: LogRecord): void; }
  export function registerSink(sink: LogSink): void;
  export function clearSinks(): void;                 // tests only
  export function setLogLevel(level: LogLevel): void;
  export function getLogLevel(): LogLevel;
  export function log(level: LogLevel, event: string, fields?: LogFields): void;
  export function logError(fn: string, error: unknown, fields?: LogFields): void;
  export function startTimer(): () => number;
  ```

- [ ] **Step 1: Write the failing tests**

`redact.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { MAX_FIELD_CHARS, redactFields, redactMessage } from "./redact";

const HOME = "/Users/someone";

describe("redactFields", () => {
  it("replaces a content-named field with its character count, never the text", () => {
    const out = redactFields({ question: "what is our price?", answerChars: 12 }, HOME)!;
    expect(out.question).toBeUndefined();
    expect(out.questionChars).toBe(18);
    expect(out.answerChars).toBe(12);
    expect(JSON.stringify(out)).not.toContain("price");
  });

  it("covers every content-ish key name", () => {
    const out = redactFields(
      { transcript: "ab", prompt: "abc", instruction: "abcd", content: "abcde", note: "abcdef", body: "a", caption: "ab", text: "abc" },
      HOME,
    )!;
    expect(out).toEqual({
      transcriptChars: 2, promptChars: 3, instructionChars: 4, contentChars: 5,
      noteChars: 6, bodyChars: 1, captionChars: 2, textChars: 3,
    });
  });

  it("reduces a path under the home directory to its basename", () => {
    const out = redactFields({ file: `${HOME}/Library/Application Support/desktop/sessions/s1/events.jsonl` }, HOME)!;
    expect(out.file).toBe("events.jsonl");
  });

  it("hides an API-key-shaped value", () => {
    const out = redactFields({ key: "AIzaSyB1_this-looks-like-a-real-google-key-xyz" }, HOME)!;
    expect(out.key).toBe("[redacted]");
  });

  it("truncates a long value and flags it", () => {
    const out = redactFields({ reason: "x".repeat(500) }, HOME)!;
    expect(String(out.reason)).toHaveLength(MAX_FIELD_CHARS + 1); // the ellipsis
    expect(out.reason_truncated).toBe(true);
  });

  it("passes primitives through and returns undefined for nothing", () => {
    expect(redactFields({ ms: 12, ok: true, nothing: null }, HOME)).toEqual({ ms: 12, ok: true, nothing: null });
    expect(redactFields(undefined, HOME)).toBeUndefined();
  });
});

describe("redactMessage", () => {
  it("strips home paths and api keys from a free-form message", () => {
    expect(redactMessage(`failed reading ${HOME}/secret/notes.md`, HOME)).toBe("failed reading notes.md");
    expect(redactMessage("bad key AIzaSyB1_this-looks-like-a-real-google-key-xyz", HOME)).toBe("bad key [redacted]");
  });
});
```

`log.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LogRecord } from "@shared/types/log";
import { clearSinks, log, logError, registerSink, setLogLevel, startTimer } from "./log";

function collector() {
  const records: LogRecord[] = [];
  registerSink({ name: "collector", write: (r) => records.push(r) });
  return records;
}

beforeEach(() => { clearSinks(); setLogLevel("debug"); });
afterEach(() => { clearSinks(); });

describe("log", () => {
  it("builds a record with the level, event, pid and an ISO timestamp", () => {
    const records = collector();
    log("info", "ask.started", { action: "assist-me" });
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ level: "info", event: "ask.started", origin: "main", pid: process.pid });
    expect(records[0]!.fields).toEqual({ action: "assist-me" });
    expect(Date.parse(records[0]!.t)).not.toBeNaN();
  });

  it("drops a record below the active level before building fields", () => {
    const records = collector();
    setLogLevel("warn");
    const build = vi.fn(() => "x");
    log("info", "ask.started", { action: build() as string });
    expect(records).toHaveLength(0);
    log("error", "ask.failed");
    expect(records).toHaveLength(1);
  });

  it("redacts through the same path every sink sees", () => {
    const records = collector();
    log("info", "ask.started", { question: "secret words" });
    expect(JSON.stringify(records[0])).not.toContain("secret words");
    expect(records[0]!.fields!.questionChars).toBe(12);
  });

  it("never lets a throwing sink reach the caller, and still feeds the others", () => {
    const records: LogRecord[] = [];
    registerSink({ name: "boom", write: () => { throw new Error("sink is broken"); } });
    registerSink({ name: "ok", write: (r) => records.push(r) });
    expect(() => log("info", "ask.started")).not.toThrow();
    expect(records).toHaveLength(1);
  });

  it("fans out to every registered sink", () => {
    const a = collector(); const b = collector();
    log("warn", "ask.cancelled");
    expect(a).toHaveLength(1); expect(b).toHaveLength(1);
  });
});

describe("logError", () => {
  it("records the message, stack and name under err, with fn as a field", () => {
    const records = collector();
    logError("runAsk", new Error("provider exploded"), { askId: "a1" });
    expect(records[0]).toMatchObject({ level: "error", event: "error" });
    expect(records[0]!.fields).toMatchObject({ fn: "runAsk", askId: "a1" });
    expect(records[0]!.err).toMatchObject({ message: "provider exploded", name: "Error" });
    expect(records[0]!.err!.stack).toContain("provider exploded");
  });

  it("stringifies a non-Error throw", () => {
    const records = collector();
    logError("runAsk", "just a string");
    expect(records[0]!.err).toMatchObject({ message: "just a string" });
    expect(records[0]!.err!.stack).toBeUndefined();
  });
});

describe("startTimer", () => {
  it("returns elapsed milliseconds as a rounded number", async () => {
    const stop = startTimer();
    await new Promise((r) => setTimeout(r, 12));
    const ms = stop();
    expect(ms).toBeGreaterThanOrEqual(10);
    expect(Number.isInteger(ms)).toBe(true);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `bun run --cwd apps/desktop test -- observability`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement**

`apps/desktop/src/shared/types/log.ts`:

```ts
/**
 * The shape of one structured log record (spec 2026-09-12 §3.1). Shared
 * because the renderer forwards records to main over IPC rather than owning a
 * file of its own — one process writes, one file exists.
 */
export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/**
 * Deliberately flat and primitive-only: a nested object is how a whole
 * transcript ends up in a log by accident.
 */
export type LogFields = Record<string, string | number | boolean | null | undefined>;

export interface LogRecord {
  /** ISO 8601. */
  t: string;
  level: LogLevel;
  /** A dotted name, e.g. `ask.started`. */
  event: string;
  pid: number;
  /** `main`, or the renderer surface that forwarded this record. */
  origin: string;
  fields?: LogFields;
  err?: { message: string; stack?: string; name?: string };
}

export function isLogLevel(value: unknown): value is LogLevel {
  return typeof value === "string" && (LOG_LEVELS as readonly string[]).includes(value);
}

/** Validates what a renderer sends over `log:record`; main never trusts it. */
export function isLogRecordInput(
  value: unknown,
): value is { level: LogLevel; event: string; fields?: LogFields; err?: LogRecord["err"] } {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  if (!isLogLevel(candidate["level"])) return false;
  if (typeof candidate["event"] !== "string" || candidate["event"].length === 0) return false;
  const fields = candidate["fields"];
  if (fields !== undefined) {
    if (typeof fields !== "object" || fields === null || Array.isArray(fields)) return false;
    for (const entry of Object.values(fields as Record<string, unknown>)) {
      const kind = typeof entry;
      if (entry !== null && kind !== "string" && kind !== "number" && kind !== "boolean" && kind !== "undefined") return false;
    }
  }
  const err = candidate["err"];
  if (err !== undefined) {
    if (typeof err !== "object" || err === null) return false;
    if (typeof (err as Record<string, unknown>)["message"] !== "string") return false;
  }
  return true;
}
```

`apps/desktop/src/main/observability/redact.ts`:

```ts
/**
 * The mechanical backstop behind the "logs carry structure, never content"
 * rule (ADR-0013). The convention is that call sites pass counts; this runs
 * anyway, before any sink sees a record, because a convention that depends on
 * every future call site is not a guarantee.
 */
import { basename } from "node:path";
import type { LogFields } from "@shared/types/log";

export const MAX_FIELD_CHARS = 200;

/** A key whose value is prose rather than structure. Its text is replaced by its length. */
const CONTENT_KEY = /question|answer|text|transcript|prompt|instruction|content|note|body|caption/i;
/** Google API keys are `AIza` + 35 URL-safe characters. */
const API_KEY = /AIza[0-9A-Za-z_-]{10,}/g;

function redactPath(value: string, homeDir: string): string {
  return value.startsWith(homeDir) ? basename(value) : value;
}

export function redactMessage(message: string, homeDir: string): string {
  const withoutKeys = message.replace(API_KEY, "[redacted]");
  return withoutKeys.replace(new RegExp(`${escapeRegExp(homeDir)}[^\\s"']*`, "g"), (match) => basename(match));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function redactFields(fields: LogFields | undefined, homeDir: string): LogFields | undefined {
  if (!fields) return undefined;
  const out: LogFields = {};
  for (const [key, value] of Object.entries(fields)) {
    if (typeof value === "string" && CONTENT_KEY.test(key) && !/Chars$/.test(key)) {
      out[`${key}Chars`] = value.length;
      continue;
    }
    if (typeof value !== "string") {
      out[key] = value;
      continue;
    }
    let next = redactPath(value.replace(API_KEY, "[redacted]"), homeDir);
    if (next.length > MAX_FIELD_CHARS) {
      next = `${next.slice(0, MAX_FIELD_CHARS)}…`;
      out[`${key}_truncated`] = true;
    }
    out[key] = next;
  }
  return out;
}
```

`apps/desktop/src/main/observability/log.ts`:

```ts
/**
 * The one logging entry point for this app (spec 2026-09-12 §3, ADR-0013).
 *
 * Rules this module enforces rather than requests: a record below the active
 * level costs one comparison and is never built; every field passes through
 * `redactFields` before any sink sees it; a sink that throws cannot reach its
 * caller; and nothing here is ever awaited by a request path.
 */
import { homedir } from "node:os";
import { LOG_LEVELS, type LogFields, type LogLevel, type LogRecord } from "@shared/types/log";
import { redactFields, redactMessage } from "./redact";

export interface LogSink {
  name: string;
  write(record: LogRecord): void;
}

const sinks: LogSink[] = [];
let activeLevel: LogLevel = "info";
const HOME = homedir();

export function registerSink(sink: LogSink): void {
  sinks.push(sink);
}

/** Test-only: drops every registered sink. */
export function clearSinks(): void {
  sinks.length = 0;
}

export function setLogLevel(level: LogLevel): void {
  activeLevel = level;
}

export function getLogLevel(): LogLevel {
  return activeLevel;
}

function enabled(level: LogLevel): boolean {
  return LOG_LEVELS.indexOf(level) >= LOG_LEVELS.indexOf(activeLevel);
}

function emit(record: LogRecord): void {
  for (const sink of sinks) {
    try {
      sink.write(record);
    } catch {
      // A broken sink is not the caller's problem, and reporting it through
      // this same function would recurse.
    }
  }
}

export function log(level: LogLevel, event: string, fields?: LogFields): void {
  if (!enabled(level)) return;
  emit({
    t: new Date().toISOString(),
    level,
    event,
    pid: process.pid,
    origin: "main",
    ...(fields ? { fields: redactFields(fields, HOME) } : {}),
  });
}

/** The hub's `logError` convention: `fn` names the origin, the error carries the stack. */
export function logError(fn: string, error: unknown, fields?: LogFields): void {
  if (!enabled("error")) return;
  const isError = error instanceof Error;
  emit({
    t: new Date().toISOString(),
    level: "error",
    event: "error",
    pid: process.pid,
    origin: "main",
    fields: redactFields({ ...fields, fn }, HOME),
    err: {
      message: redactMessage(isError ? error.message : String(error), HOME),
      ...(isError && error.stack ? { stack: redactMessage(error.stack, HOME) } : {}),
      ...(isError ? { name: error.name } : {}),
    },
  });
}

/** Starts a stopwatch; the returned function reports whole elapsed milliseconds. */
export function startTimer(): () => number {
  const startedAt = Date.now();
  return () => Date.now() - startedAt;
}

/** Used by the IPC handler so a forwarded renderer record keeps its own origin. */
export function emitForwarded(record: Omit<LogRecord, "t" | "pid">): void {
  if (!enabled(record.level)) return;
  emit({
    ...record,
    t: new Date().toISOString(),
    pid: process.pid,
    ...(record.fields ? { fields: redactFields(record.fields, HOME) } : {}),
    ...(record.err
      ? { err: { ...record.err, message: redactMessage(record.err.message, HOME), ...(record.err.stack ? { stack: redactMessage(record.err.stack, HOME) } : {}) } }
      : {}),
  });
}
```

- [ ] **Step 4: Run to verify pass**

Run: `bun run --cwd apps/desktop test -- observability`
Expected: PASS. If the truncation test's exact length is off by one, fix the TEST's expectation to match a deliberate implementation, not the other way round.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/main/observability apps/desktop/src/shared/types/log.ts
git commit -m "feat(desktop): a structured log function with enforced redaction"
```

---

### Task 2: The file sink

**Files:**

- Create: `apps/desktop/src/main/observability/file-sink.ts`
- Create: `apps/desktop/src/main/observability/file-sink.test.ts`

**Interfaces:**

- Consumes: `LogRecord`, `LogSink` from Task 1.
- Produces:

  ```ts
  export const MAX_QUEUE = 1_000;
  export const FLUSH_INTERVAL_MS = 2_000;
  export const FLUSH_AT_QUEUED = 100;
  export const LOG_RETENTION_DAYS = 7;
  export const MAX_LOG_BYTES = 5 * 1024 * 1024;
  export function logFileName(now: Date): string;                 // `desktop-YYYY-MM-DD.jsonl`
  export interface FileSink extends LogSink { flush(): Promise<void>; dispose(): Promise<void>; }
  export function createFileSink(logsDir: string, options?: { now?: () => Date }): FileSink;
  export async function pruneOldLogs(logsDir: string, retentionDays: number, now?: Date): Promise<string[]>;
  ```

- [ ] **Step 1: Write the failing tests**

```ts
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAX_QUEUE, createFileSink, logFileName, pruneOldLogs } from "./file-sink";
import type { LogRecord } from "@shared/types/log";

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "logsink-")); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

const record = (event: string): LogRecord => ({ t: "2026-09-12T00:00:00.000Z", level: "info", event, pid: 1, origin: "main" });

describe("file sink", () => {
  it("names the file by date", () => {
    expect(logFileName(new Date("2026-09-12T23:00:00Z"))).toMatch(/^desktop-\d{4}-\d{2}-\d{2}\.jsonl$/);
  });

  it("writes one valid JSON line per record after a flush, and nothing before", async () => {
    const sink = createFileSink(dir);
    sink.write(record("a")); sink.write(record("b"));
    expect(await readdir(dir)).toHaveLength(0);
    await sink.flush();
    const file = (await readdir(dir))[0]!;
    const lines = (await readFile(join(dir, file), "utf8")).trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines.map((l) => JSON.parse(l).event)).toEqual(["a", "b"]);
    await sink.dispose();
  });

  it("appends across flushes rather than truncating", async () => {
    const sink = createFileSink(dir);
    sink.write(record("first")); await sink.flush();
    sink.write(record("second")); await sink.flush();
    const file = (await readdir(dir))[0]!;
    expect((await readFile(join(dir, file), "utf8")).trim().split("\n")).toHaveLength(2);
    await sink.dispose();
  });

  it("drops the oldest record past the cap and reports the count once", async () => {
    const sink = createFileSink(dir);
    for (let i = 0; i < MAX_QUEUE + 5; i++) sink.write(record(`e${i}`));
    await sink.flush();
    const file = (await readdir(dir))[0]!;
    const lines = (await readFile(join(dir, file), "utf8")).trim().split("\n").map((l) => JSON.parse(l));
    expect(lines.filter((r) => r.event === "log.dropped")).toHaveLength(1);
    expect(lines.find((r) => r.event === "log.dropped").fields.count).toBe(5);
    expect(lines.some((r) => r.event === "e0")).toBe(false);
    expect(lines.some((r) => r.event === `e${MAX_QUEUE + 4}`)).toBe(true);
    await sink.dispose();
  });

  it("never throws into its caller when the directory cannot be written", async () => {
    const blocked = join(dir, "a-file");
    await writeFile(blocked, "x");
    const sink = createFileSink(join(blocked, "nested"));
    expect(() => sink.write(record("a"))).not.toThrow();
    await expect(sink.flush()).resolves.toBeUndefined();
    await sink.dispose();
  });

  it("flushes what is queued on dispose", async () => {
    const sink = createFileSink(dir);
    sink.write(record("last"));
    await sink.dispose();
    const file = (await readdir(dir))[0]!;
    expect(await readFile(join(dir, file), "utf8")).toContain("last");
  });
});

describe("pruneOldLogs", () => {
  it("deletes files older than the retention window and keeps the rest", async () => {
    await writeFile(join(dir, "desktop-2026-09-01.jsonl"), "");
    await writeFile(join(dir, "desktop-2026-09-11.jsonl"), "");
    await writeFile(join(dir, "not-a-log.txt"), "");
    const removed = await pruneOldLogs(dir, 7, new Date("2026-09-12T00:00:00Z"));
    expect(removed).toEqual(["desktop-2026-09-01.jsonl"]);
    expect((await readdir(dir)).sort()).toEqual(["desktop-2026-09-11.jsonl", "not-a-log.txt"]);
  });

  it("returns an empty list when the directory does not exist", async () => {
    await expect(pruneOldLogs(join(dir, "missing"), 7)).resolves.toEqual([]);
  });
});
```

- [ ] **Step 2: Run to verify failure** — `bun run --cwd apps/desktop test -- file-sink` → FAIL.

- [ ] **Step 3: Implement**

Write `file-sink.ts` to satisfy exactly those tests. Required behaviour, restated so nothing is inferred:

- `createFileSink` keeps an in-memory array. `write` pushes; when the array exceeds `MAX_QUEUE` it `shift()`s the oldest and increments a `dropped` counter. When the length reaches `FLUSH_AT_QUEUED` it schedules a flush on a macrotask (do not await it in `write`). A `setInterval` of `FLUSH_INTERVAL_MS` also flushes; `unref()` the timer so it cannot hold the process open.
- `flush()` swaps the queue for an empty array, and if `dropped > 0` prepends a synthetic record `{ level: "warn", event: "log.dropped", fields: { count } }` and resets the counter. It `mkdir`s the directory recursively, then `appendFile`s the records joined by `\n` plus a trailing `\n`. Every step is inside one try/catch that swallows; a failed flush must not re-throw and must not re-queue (re-queueing a failing write is how a queue grows without bound).
- Rotation by size: before appending, `stat` the target file; if its size plus the new bytes exceeds `MAX_LOG_BYTES`, write to `desktop-<date>-2.jsonl`, then `-3`, and so on.
- `dispose()` clears the interval and awaits one final `flush()`.
- `pruneOldLogs` lists the directory, matches `desktop-YYYY-MM-DD(-N)?.jsonl`, parses the date, deletes anything older than `retentionDays` days before `now`, and returns the deleted names sorted. A missing directory resolves to `[]`.

- [ ] **Step 4: Run to verify pass** — `bun run --cwd apps/desktop test -- file-sink` → PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/main/observability/file-sink.ts apps/desktop/src/main/observability/file-sink.test.ts
git commit -m "feat(desktop): a batched, rotating JSONL log file sink"
```

---

### Task 3: Wire logging into the main process

**Files:**

- Create: `apps/desktop/src/main/observability/install.ts` (+ test)
- Modify: `apps/desktop/src/main/index.ts`

**Interfaces:**

- Produces:

  ```ts
  export interface InstalledLogging { logsDir: string; dispose(): Promise<void>; }
  export function resolveLogLevel(env: NodeJS.ProcessEnv, isDev: boolean): LogLevel;
  export function installLogging(options: { userData: string; isDev: boolean; env?: NodeJS.ProcessEnv; appVersion: string }): InstalledLogging;
  ```

- [ ] **Step 1: Tests** (`install.test.ts`)

```ts
it("uses OVERLAY_LOG_LEVEL when it names a level, debug in dev, info in production", () => {
  expect(resolveLogLevel({ OVERLAY_LOG_LEVEL: "warn" }, false)).toBe("warn");
  expect(resolveLogLevel({ OVERLAY_LOG_LEVEL: "nonsense" }, false)).toBe("info");
  expect(resolveLogLevel({}, true)).toBe("debug");
  expect(resolveLogLevel({}, false)).toBe("info");
});

it("creates the logs directory under userData and logs one app.started record", async () => {
  const userData = await mkdtemp(join(tmpdir(), "userdata-"));
  const installed = installLogging({ userData, isDev: false, env: {}, appVersion: "1.2.3" });
  expect(installed.logsDir).toBe(join(userData, "logs"));
  await installed.dispose();
  const file = (await readdir(installed.logsDir))[0]!;
  const lines = (await readFile(join(installed.logsDir, file), "utf8")).trim().split("\n").map((l) => JSON.parse(l));
  expect(lines[0]).toMatchObject({ event: "app.started", fields: { appVersion: "1.2.3" } });
});
```

- [ ] **Step 2: Run to verify failure.**

- [ ] **Step 3: Implement.** `installLogging` calls `setLogLevel(resolveLogLevel(...))`, registers a console sink only when `isDev`, creates and registers the file sink at `join(userData, "logs")`, fires `pruneOldLogs` detached (never awaited), logs `app.started` with `appVersion`, `platform: process.platform`, `arch: process.arch` and `electron: process.versions.electron`, and returns `{ logsDir, dispose }`.

  In `apps/desktop/src/main/index.ts`, call it as the FIRST thing inside `bootstrap()` after `userData` is known, so everything later in boot can log. Then register, once:

  ```ts
  process.on("uncaughtException", (error) => logError("process:uncaughtException", error));
  process.on("unhandledRejection", (reason) => logError("process:unhandledRejection", reason));
  app.on("before-quit", () => { void logging.dispose(); });
  ```

  Replace the existing `console.warn` in `reasoning-provider.ts` with `logError("reasoning-provider:evidence", error)` if it is the evidence-write warning, or the closest matching `fn` tag otherwise.

- [ ] **Step 4: Verify** — `bun run --cwd apps/desktop test -- observability`, then `bun run check-types`.

- [ ] **Step 5: Commit** — `git commit -m "feat(desktop): install logging at boot and catch process-level crashes"`.

---

### Task 4: The renderer bridge and an error boundary

**Files:**

- Modify: `apps/desktop/src/shared/types/ipc.ts` (add `logRecord: "log:record"`)
- Modify: `apps/desktop/src/shared/types/electron-api.ts` (add `log: { record(input): void }`)
- Modify: `apps/desktop/src/preload/index.ts`
- Create: `apps/desktop/src/main/ipc/log.ipc.ts` (+ test)
- Create: `apps/desktop/src/renderer/src/lib/log.ts` (+ test)
- Create: `apps/desktop/src/renderer/src/app/error-boundary.tsx` (+ test)
- Modify: `apps/desktop/src/renderer/src/app/app.tsx` (wrap each surface)
- Modify: `apps/desktop/src/renderer/src/test/fake-api.ts` (record forwarded logs)
- Modify: `packages/i18n/messages/{en,es}.json`

**Design:** `log:record` is `ipcRenderer.send` (fire and forget), not `invoke` — the renderer must never await a log. `registerLogIpc({ getSurfaceForWebContents })` validates with `isLogRecordInput`, rejects anything else silently after counting it, and calls `emitForwarded` with `origin` set to the sending window's surface. The renderer's `log.ts` mirrors the main signature and additionally installs `window.onerror` and `unhandledrejection` handlers once per surface.

`ErrorBoundary` renders `t("app.errorTitle")` and `t("app.errorBody")` instead of a blank window, and reports through `logError("ErrorBoundary", error, { componentStack: info.componentStack })` — note `componentStack` is truncated by the redactor, which is correct.

New i18n keys: `app.errorTitle` (en "Something went wrong." / es "Algo salió mal."), `app.errorBody` (en "This panel stopped responding. Closing and reopening it usually fixes it." / es "Este panel dejó de responder. Cerrarlo y volver a abrirlo suele arreglarlo.").

- [ ] **Step 1:** Tests — the IPC handler drops a malformed record and accepts a well-formed one with the right `origin`; the renderer helper forwards level, event and fields through `window.api.log.record`; the boundary renders the fallback and reports once when a child throws.
- [ ] **Step 2:** Run to verify failure.
- [ ] **Step 3:** Implement as described.
- [ ] **Step 4:** `bun run --cwd apps/desktop test`, `bun run --cwd packages/i18n test`, rebuild i18n, `bun run check-types`.
- [ ] **Step 5:** `git commit -m "feat(desktop): renderer log bridge and a reporting error boundary"`.

---

### Task 5: The abort signal, two deadlines, and exactly one terminal event

**Files:**

- Create: `apps/desktop/src/main/ai/ask-deadlines.ts` (+ test)
- Modify: `apps/desktop/src/main/ai/ask-session.ts`, `ask-session.test.ts`
- Modify: `packages/i18n/messages/{en,es}.json`

**Interfaces:**

- Produces:
  ```ts
  export const ASK_FIRST_CHUNK_TIMEOUT_MS = 20_000;
  export const ASK_OVERALL_TIMEOUT_MS = 120_000;
  export type DeadlineKind = "first-chunk" | "overall";
  export interface DeadlineOptions { firstChunkMs: number; overallMs: number; onTimeout: (kind: DeadlineKind) => void; signal: AbortSignal; now?: () => number; setTimer?: typeof setTimeout; clearTimer?: typeof clearTimeout; }
  /** Wraps a provider stream so it ends if the first event is late or the whole run runs long. Yields everything the source yields, then returns. */
  export function withDeadlines<T>(source: AsyncIterable<T>, options: DeadlineOptions): AsyncIterable<T>;
  ```

**Design:** `withDeadlines` arms a first-chunk timer; the first yielded item disarms it and arms the overall timer. On either expiry it calls `onTimeout(kind)` and stops iterating. `runAsk` supplies `onTimeout` as a function that aborts its own controller — which is what actually cancels the HTTP request now that the signal is passed through — and records which kind fired so it can yield the right message afterwards.

`runAsk` changes:

1. `result.port.sendToProvider(providerRequest, signal)` — the signal is passed.
2. The loop iterates `withDeadlines(result.port.sendToProvider(providerRequest, signal), {...})`.
3. A `sawTerminal` flag is set by `done` and `error`. After the loop: if `signal.aborted` yield `cancelled`; else if a deadline fired yield `{ type: "error", message: <timeout message> }`; else if `!sawTerminal` yield `{ type: "error", message: <no-terminal message> }`. Exactly one terminal leaves this function on every path.
4. `runAsk` needs its own `AbortController` chained to the incoming signal so `onTimeout` can abort without the caller's controller: create `const runController = new AbortController()`, abort it when the incoming `signal` aborts, and pass `runController.signal` to the provider.

New i18n keys (main reads them? No — main yields a plain string): the two messages live as exported constants in `ask-deadlines.ts` in English, because `AskStreamEvent.error.message` is already a provider-supplied English string elsewhere in this app and the renderer renders it verbatim through `ask.error`. Add a comment saying so.

```ts
export const ASK_TIMEOUT_MESSAGE = "The model did not respond in time. Nothing was saved — try again, or switch models in Settings.";
export const ASK_NO_TERMINAL_MESSAGE = "The model closed the connection without finishing an answer. Nothing was saved — try again.";
```

- [ ] **Step 1: Tests**

`ask-deadlines.test.ts` uses fake timers via the injected `setTimer`/`clearTimer`/`now` so nothing sleeps:

- a source that never yields fires `onTimeout("first-chunk")` and the wrapped iterable ends;
- a source that yields once then stalls fires `onTimeout("overall")`, and the already-yielded item was delivered;
- a source that completes normally fires neither and delivers everything;
- an already-aborted signal ends immediately.

`ask-session.test.ts` additions:

- the fake port records the `signal` argument and it is defined (this is the regression test for the Phase 8 defect);
- a port that yields nothing and never ends produces exactly one `error` event carrying `ASK_TIMEOUT_MESSAGE`, and appends nothing;
- a port that ends without a terminal event produces exactly one `error` carrying `ASK_NO_TERMINAL_MESSAGE`, and appends nothing;
- aborting the incoming signal mid-stream yields `cancelled` and appends nothing;
- every existing test still passes: the happy path yields exactly one `done`.

Inject the deadline values through `AskSessionDeps` (`deadlines?: { firstChunkMs: number; overallMs: number }`, defaulting to the constants) so tests use 5 ms instead of 20 s.

- [ ] **Step 2: Run to verify failure.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Verify** — `bun run --cwd apps/desktop test -- ask-session ask-deadlines`, then the full desktop suite.
- [ ] **Step 5: Commit** — `git commit -m "fix(desktop): an Ask can no longer hang forever"`.

---

### Task 6: Cancel from the composer

**Files:**

- Modify: `apps/desktop/src/shared/types/ipc.ts` (`askCancel: "ask:cancel"`), `electron-api.ts` (`ask.cancel(askId)`), `preload/index.ts`
- Modify: `apps/desktop/src/main/ipc/ask.ipc.ts` (+ test)
- Modify: `apps/desktop/src/renderer/src/features/ask/use-ask.ts`, `ask-panel.tsx` (+ tests)
- Modify: `apps/desktop/src/renderer/src/test/fake-api.ts`
- Modify: `packages/i18n/messages/{en,es}.json`

**Design:** `ask:cancel` takes `{ askId }`, aborts that entry in `controllers`, and is a no-op for an unknown id. `useAsk` exposes `cancel()` which calls it for the active ask. The composer shows a Cancel button whenever `isAsking`, beside the processing line, labelled `ask.cancelRun` (en "Cancel", es "Cancelar" — reuse `ask.cancel` if its wording fits both uses; if not, add `ask.cancelRun`). Cancelling must leave the composer usable immediately.

- [ ] Steps 1-5 as in the other tasks: tests first (cancel sends the active askId; an unknown id is ignored in main; the button appears only while streaming and returns the composer to idle), implement, verify, commit `"feat(desktop): cancel a running Ask from the composer"`.

---

### Task 7: Token usage reaches the log

**Files:**

- Modify: `packages/overlay-core/src/provider-port.ts` (+ test)
- Modify: `apps/desktop/src/main/ai/gemini-text-adapter.ts`, `gemini-provider.ts` (+ tests)
- Modify: `apps/desktop/src/main/ai/gemini-sdk-types.ts`

**Interfaces:**

```ts
export interface ProviderUsage { inputTokens: number; outputTokens: number; totalTokens: number; cachedTokens?: number }
// ProviderStreamEvent's done case gains `usage?: ProviderUsage`
```

**Design:** the adapter reads `usageMetadata` off each streamed chunk, keeping the last one that carries it (Gemini reports cumulative usage on the final chunk), and puts it on its `RUN_FINISHED` yield. `gemini-provider.ts` keeps it and attaches it to its own `done`. A provider that reports nothing yields `done` with `usage` absent — the log then records `null`, never `0`. `collectProviderResponse` gains `usage` on its result too, so the digest could use it later.

- [ ] Tests: a fake SDK stream whose last chunk carries `usageMetadata` produces a `done` with the mapped counts; one without produces a `done` with no `usage`; the existing adapter tests keep passing.
- [ ] Steps 2-5, commit `"feat(desktop): providers report token usage on the done event"`.

---

### Task 8: Instrument the Ask lifecycle

**Files:**

- Modify: `apps/desktop/src/main/ai/ask-session.ts` (+ test)
- Modify: `apps/desktop/src/main/ipc/ask.ipc.ts`
- Modify: `apps/desktop/src/main/ipc/thread.ipc.ts` (capture failure)

**Design:** add the call sites from spec §4.1 — `ask.started`, `ask.barrier`, `ask.first_chunk`, `ask.tool_call`, `ask.finished`, `ask.failed`, `ask.timeout`, `ask.cancelled`, `ask.refused`, `provider.resolved`, `capture.failed`. Fields exactly as the spec's table names them. `ask.started` carries `systemPromptChars` and `userMessageChars` (lengths, never the text) and `imageBytes` computed from the decoded base64 length. Use `startTimer()` once at the top of `runAsk` so every event reports `ms` from the same origin.

The test asserts the sequence for a happy path by registering a collector sink: `ask.started` then `ask.first_chunk` then `ask.finished`, with `askId` on all three and no field containing the question or answer text.

- [ ] Steps 1-5, commit `"feat(desktop): record the Ask lifecycle in the log"`.

---

### Task 9: Gate, manual check, and records

- [ ] `bun run build --filter='@invisible-assistant/*' && bun run verify` → exit 0. Record the counts.
- [ ] Manual, on this machine: run the app, start a session, press Analyze screen, let it answer; then `tail` the day's file under `<userData>/logs/` and confirm `ask.started`, `ask.first_chunk` and `ask.finished` are there with token counts, and that no line contains the question or the answer text. Then press Analyze screen and Cancel mid-stream, and confirm `ask.cancelled` with `cause: "user"` and that the composer frees up.
- [ ] Append a `## Observability block A` entry to `docs/progress.md`: what was built, the gate table, the manual outcomes, and the statement that the 2026-09-11 hang's specific cause remains unknown because nothing logged it — what changed is that the next one ends by itself and leaves a record.
- [ ] Commit `"docs(desktop): record observability block A"`.

## Self-review against the spec

§3.1 shape → Task 1. §3.2/§3.3 sinks and cost → Task 2. §3.4 level → Task 3. §3.5 renderer → Task 4. §3.6 redaction → Task 1. §4.1 events → Task 8. §4.2 usage → Task 7. §5.1 signal, §5.2 deadlines, §5.3 terminal guarantee → Task 5. §5.4 cancel → Task 6. §5.5 renderer reset → Task 6.
Block B (PostHog, settings toggle, deviceId) is deliberately absent; Task 1's `registerSink` is the seam it will use.
