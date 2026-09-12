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
      if (
        entry !== null &&
        kind !== "string" &&
        kind !== "number" &&
        kind !== "boolean" &&
        kind !== "undefined"
      )
        return false;
    }
  }
  const err = candidate["err"];
  if (err !== undefined) {
    if (typeof err !== "object" || err === null) return false;
    if (typeof (err as Record<string, unknown>)["message"] !== "string") return false;
  }
  return true;
}
