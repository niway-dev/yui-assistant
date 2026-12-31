/**
 * Append-only JSONL event log: one {@link SessionEvent} per line.
 *
 * Per D26 (carried as *reasoning*, not code): a full-document rewrite on every
 * save means a crash during that rewrite can destroy the whole session, and
 * the exposure grows with the meeting. Appending one line per event removes
 * both problems — nothing that grows is ever rewritten, and a crash costs at
 * most the line that was mid-write. `readEventLog` recovers everything before
 * a torn final line rather than throwing (see "crash mid-write" test).
 *
 * The filesystem root is always caller-supplied (a full file path) — this
 * module never resolves a path itself (no `app.getPath`, no default
 * directory), which is what keeps it importable with no Electron present.
 */

import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
  ASK_ACTION_KINDS,
  GAP_REASONS,
  isVoiceId,
  type GapReason,
  type AskActionKind,
  type AskSources,
  type SessionEvent,
  type SessionEventKind,
} from "./session-context";

const VALID_KINDS: ReadonlySet<SessionEventKind> = new Set([
  "speech",
  "screen",
  "ask",
  "checklist",
  "explanation",
  "recap",
  "gap",
  "part",
]);

const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function isAskSources(value: unknown): value is AskSources {
  if (typeof value !== "object" || value === null) return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s.profile === "boolean" &&
    (s.transcript === "none" || s.transcript === "bounded") &&
    typeof s.image === "boolean"
  );
}

/** A well-formed event of a kind this version does not know — a newer writer's, not corruption. */
function isUnknownKind(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    isFiniteNumber(record.t) &&
    typeof record.kind === "string" &&
    !VALID_KINDS.has(record.kind as SessionEventKind)
  );
}

/** Runtime shape check — this package has no schema-validation dependency by design (see README). */
export function isValidSessionEvent(value: unknown): value is SessionEvent {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  if (typeof record.t !== "number" || !Number.isFinite(record.t)) return false;
  if (typeof record.kind !== "string" || !VALID_KINDS.has(record.kind as SessionEventKind))
    return false;

  switch (record.kind) {
    case "speech":
      return (
        (record.speaker === "them" || record.speaker === "me") &&
        typeof record.text === "string" &&
        (record.voiceId === undefined ||
          (isVoiceId(record.voiceId) && record.voiceId.startsWith(`${record.speaker}:`))) &&
        (record.echo === undefined || record.echo === true) &&
        (record.durationMs === undefined ||
          (typeof record.durationMs === "number" && Number.isFinite(record.durationMs)))
      );
    case "screen":
      return (
        typeof record.imageRef === "string" &&
        (record.caption === undefined || typeof record.caption === "string")
      );
    case "ask":
      return (
        (record.question === null || typeof record.question === "string") &&
        typeof record.answer === "string" &&
        (record.imageRef === undefined || typeof record.imageRef === "string") &&
        (record.mode === undefined || record.mode === "context" || record.mode === "general") &&
        (record.askId === undefined || typeof record.askId === "string") &&
        (record.action === undefined ||
          ASK_ACTION_KINDS.includes(record.action as AskActionKind)) &&
        (record.evidenceRef === undefined || typeof record.evidenceRef === "string") &&
        (record.sources === undefined || isAskSources(record.sources)) &&
        (record.requestedModelId === undefined || typeof record.requestedModelId === "string")
      );
    case "checklist":
      return typeof record.itemId === "string" && typeof record.status === "string";
    case "explanation":
      return (
        typeof record.explanationId === "string" &&
        typeof record.parentAskId === "string" &&
        typeof record.text === "string" &&
        typeof record.modelId === "string"
      );
    case "recap":
      return (
        typeof record.recapId === "string" &&
        isFiniteNumber(record.coverageStartMs) &&
        isFiniteNumber(record.coverageEndMs) &&
        (record.predecessorRecapId === undefined ||
          typeof record.predecessorRecapId === "string") &&
        typeof record.text === "string" &&
        typeof record.modelId === "string" &&
        isFiniteNumber(record.chunks)
      );
    case "gap":
      return (
        (record.channel === "mic" || record.channel === "system") &&
        isFiniteNumber(record.durationMs) &&
        record.durationMs >= 0 &&
        GAP_REASONS.includes(record.reason as GapReason)
      );
    case "part":
      return Number.isSafeInteger(record.index) && (record.index as number) >= 0;
    default:
      return false;
  }
}

export interface EventLogWriter {
  /** Appends one event as one JSON line. Creates the file and its parent directories if missing. */
  append(event: SessionEvent): Promise<void>;
}

export function createEventLogWriter(filePath: string): EventLogWriter {
  return {
    async append(event: SessionEvent): Promise<void> {
      await mkdir(dirname(filePath), { recursive: true });
      await appendFile(filePath, `${JSON.stringify(event)}\n`, "utf8");
    },
  };
}

export interface ReadEventLogResult {
  events: SessionEvent[];
  /**
   * UTF-8 byte length of the torn final line that was discarded, or 0 if the
   * file ended cleanly (or was empty/absent). A non-zero value here is
   * expected and recoverable — it means a crash mid-write cost exactly one
   * line, never more.
   */
  discardedTrailingBytes: number;
}

/**
 * Parses raw JSONL text. Exported separately from {@link readEventLog} so the
 * parsing/recovery logic is testable without touching the filesystem.
 *
 * Recovery rule: only the *final* line, and only when the file does not end
 * with a newline, is treated as possibly torn — an append-only writer can
 * only ever leave its very last write incomplete. A malformed line anywhere
 * else in the file is a deeper corruption, not an in-progress write, and is
 * not silently swallowed.
 */
export function parseEventLog(raw: string): ReadEventLogResult {
  if (raw.length === 0) {
    return { events: [], discardedTrailingBytes: 0 };
  }

  const endsWithNewline = raw.endsWith("\n");
  const lines = raw.split("\n");
  if (endsWithNewline) {
    lines.pop(); // trailing "" from the split after the final \n
  }

  const events: SessionEvent[] = [];
  let discardedTrailingBytes = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const isLastLine = i === lines.length - 1;

    if (line.length === 0) {
      continue; // tolerate stray blank lines defensively; never produced by the writer itself
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (error) {
      if (isLastLine && !endsWithNewline) {
        discardedTrailingBytes = byteLength(line);
        continue;
      }
      throw new Error(`event-log: corrupt JSON on line ${i + 1}: ${(error as Error).message}`);
    }

    if (!isValidSessionEvent(parsed)) {
      if (isLastLine && !endsWithNewline) {
        discardedTrailingBytes = byteLength(line);
        continue;
      }
      // A kind this version does not know was written by a newer one (the
      // `gap` kind, ADR-0037, is the first such addition): skipped, so an
      // older reader still opens the session instead of calling it corrupt.
      if (isUnknownKind(parsed)) continue;
      throw new Error(`event-log: line ${i + 1} does not match a known SessionEvent shape`);
    }

    events.push(parsed);
  }

  return { events, discardedTrailingBytes };
}

/** Reads and parses an event log file. A missing file reads as empty, never throws. */
export async function readEventLog(filePath: string): Promise<ReadEventLogResult> {
  let raw: string;
  try {
    raw = await readFile(filePath, "utf8");
  } catch (error) {
    if (isEnoent(error)) {
      return { events: [], discardedTrailingBytes: 0 };
    }
    throw error;
  }
  return parseEventLog(raw);
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function isEnoent(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: unknown }).code === "ENOENT"
  );
}
