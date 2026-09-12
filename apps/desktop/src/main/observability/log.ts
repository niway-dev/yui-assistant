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
import {
  MAX_FIELD_CHARS,
  MAX_MESSAGE_CHARS,
  MAX_STACK_CHARS,
  redactFields,
  redactMessage,
} from "./redact";

export interface LogSink {
  name: string;
  write(record: LogRecord): void;
}

const sinks: LogSink[] = [];
let activeLevel: LogLevel = "info";
const HOME = homedir();

export function registerSink(sink: LogSink): void {
  // `installLogging` can legitimately run more than once in a process (macOS
  // `activate` re-runs `bootstrap()`), and a duplicate sink of the same name
  // means every record is written twice — so a second sink under a name
  // already registered is ignored rather than stacked.
  if (sinks.some((existing) => existing.name === sink.name)) return;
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
      message: redactMessage(isError ? error.message : String(error), HOME, MAX_MESSAGE_CHARS),
      ...(isError && error.stack
        ? { stack: redactMessage(error.stack, HOME, MAX_STACK_CHARS) }
        : {}),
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
    // A renderer's own `event` string is untrusted input exactly like
    // `err.message`/`err.stack` below — scrubbed and capped the same way,
    // at the same `MAX_FIELD_CHARS` bound the rest of this module's free
    // text uses, rather than trusted verbatim.
    event: redactMessage(record.event, HOME, MAX_FIELD_CHARS),
    t: new Date().toISOString(),
    pid: process.pid,
    ...(record.fields ? { fields: redactFields(record.fields, HOME) } : {}),
    ...(record.err
      ? {
          err: {
            ...record.err,
            message: redactMessage(record.err.message, HOME, MAX_MESSAGE_CHARS),
            ...(record.err.stack
              ? { stack: redactMessage(record.err.stack, HOME, MAX_STACK_CHARS) }
              : {}),
            ...(record.err.name
              ? { name: redactMessage(record.err.name, HOME, MAX_FIELD_CHARS) }
              : {}),
          },
        }
      : {}),
  });
}
