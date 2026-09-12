/**
 * The durable half of observability (spec 2026-09-12 §3.2, ADR-0013): a JSONL
 * file sink that batches writes, rotates by size, and prunes by age. It never
 * awaits inside `write` and never lets a failing flush re-throw or re-queue —
 * a bounded queue that re-queues its own failures is not bounded.
 */
import { appendFile, mkdir, readdir, stat, unlink } from "node:fs/promises";
import { join } from "node:path";
import type { LogRecord } from "@shared/types/log";
import type { LogSink } from "./log";

export const MAX_QUEUE = 1_000;
export const FLUSH_INTERVAL_MS = 2_000;
export const FLUSH_AT_QUEUED = 100;
export const LOG_RETENTION_DAYS = 7;
export const MAX_LOG_BYTES = 5 * 1024 * 1024;

const LOG_FILE_RE = /^desktop-(\d{4}-\d{2}-\d{2})(?:-(\d+))?\.jsonl$/;

export function logFileName(now: Date): string {
  const iso = now.toISOString().slice(0, 10);
  return `desktop-${iso}.jsonl`;
}

function rotatedName(baseName: string, index: number): string {
  if (index <= 1) return baseName;
  return baseName.replace(/\.jsonl$/, `-${index}.jsonl`);
}

export interface FileSink extends LogSink {
  flush(): Promise<void>;
  dispose(): Promise<void>;
}

export function createFileSink(logsDir: string, options?: { now?: () => Date }): FileSink {
  const now = options?.now ?? (() => new Date());
  let queue: LogRecord[] = [];
  let dropped = 0;
  let flushScheduled = false;

  function scheduleFlush(): void {
    if (flushScheduled) return;
    flushScheduled = true;
    setTimeout(() => {
      flushScheduled = false;
      void flush();
    }, 0);
  }

  const interval = setInterval(() => {
    void flush();
  }, FLUSH_INTERVAL_MS);
  interval.unref();

  async function targetFilePath(baseName: string, bytesToWrite: number): Promise<string> {
    let index = 1;
    for (;;) {
      const candidate = join(logsDir, rotatedName(baseName, index));
      try {
        const info = await stat(candidate);
        if (info.size + bytesToWrite <= MAX_LOG_BYTES) return candidate;
      } catch {
        // Does not exist yet: this is a fine target.
        return candidate;
      }
      index += 1;
    }
  }

  async function flush(): Promise<void> {
    if (queue.length === 0 && dropped === 0) return;
    const records = queue;
    queue = [];
    const droppedCount = dropped;
    dropped = 0;
    if (droppedCount > 0) {
      records.unshift({
        t: new Date().toISOString(),
        level: "warn",
        event: "log.dropped",
        pid: process.pid,
        origin: "main",
        fields: { count: droppedCount },
      });
    }
    if (records.length === 0) return;

    // Serialize each record on its own: a single circular reference or
    // BigInt must not throw before `JSON.stringify` reaches the rest of the
    // batch and silently discard every other record in it.
    const lines: string[] = [];
    let serializeFailed = 0;
    for (const r of records) {
      try {
        lines.push(JSON.stringify(r));
      } catch {
        serializeFailed += 1;
      }
    }
    if (serializeFailed > 0) {
      lines.push(
        JSON.stringify({
          t: new Date().toISOString(),
          level: "warn",
          event: "log.serialize_failed",
          pid: process.pid,
          origin: "main",
          fields: { count: serializeFailed },
        } satisfies LogRecord),
      );
    }
    if (lines.length === 0) return;

    try {
      await mkdir(logsDir, { recursive: true });
      const body = `${lines.join("\n")}\n`;
      const baseName = logFileName(now());
      const filePath = await targetFilePath(baseName, Buffer.byteLength(body));
      await appendFile(filePath, body);
    } catch {
      // A failed flush is swallowed: the records that were in the queue are
      // gone rather than re-queued, which is what keeps the queue bounded.
    }
  }

  return {
    name: "file",
    write(record: LogRecord): void {
      queue.push(record);
      if (queue.length > MAX_QUEUE) {
        queue.shift();
        dropped += 1;
      }
      if (queue.length >= FLUSH_AT_QUEUED) scheduleFlush();
    },
    flush,
    async dispose(): Promise<void> {
      clearInterval(interval);
      await flush();
    },
  };
}

export async function pruneOldLogs(
  logsDir: string,
  retentionDays: number,
  now: Date = new Date(),
): Promise<string[]> {
  let entries: string[];
  try {
    entries = await readdir(logsDir);
  } catch {
    return [];
  }
  const cutoff = now.getTime() - retentionDays * 24 * 60 * 60 * 1000;
  const removed: string[] = [];
  for (const entry of entries) {
    const match = LOG_FILE_RE.exec(entry);
    if (!match) continue;
    const fileDate = new Date(`${match[1]}T00:00:00.000Z`);
    if (fileDate.getTime() < cutoff) {
      try {
        await unlink(join(logsDir, entry));
        removed.push(entry);
      } catch {
        // Best-effort: a file we can't remove is not this function's problem.
      }
    }
  }
  return removed.sort();
}
