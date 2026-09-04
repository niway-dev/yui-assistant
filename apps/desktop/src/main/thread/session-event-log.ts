import { join } from "node:path";
import { createEventLogWriter, readEventLog } from "@invisible-assistant/overlay-core/event-log";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";

/**
 * The event log this build actually writes to. There is no real session
 * lifecycle yet (`docs/execution-plan.md` Phase 9: "Session = folder: metadata
 * written atomically and rarely, events appended") — no start/stop, no
 * session id, no per-session folder. Until Phase 9 exists, every event this
 * app produces (currently: manual screenshots only, via `thread.ipc.ts`)
 * accumulates in **one fixed file** under `userData`, following the exact
 * pattern every prior phase's own top-level store already uses
 * (`settings.json`, `overlay-window.json`). This is a deliberate,
 * clearly-named placeholder — not a session boundary of any kind — flagged
 * explicitly in `docs/progress.md`'s Phase 7 entry so Phase 9 replaces it
 * with real per-session files rather than rediscovering the gap.
 *
 * `createEventLogWriter`/`readEventLog` (`@invisible-assistant/overlay-core/event-log`,
 * Phase 5) already do the actual work — append-only JSONL, torn-final-line
 * tolerant. This module only resolves *where* that file lives for this
 * build and wraps the two calls `thread.ipc.ts` needs into one small
 * interface, so a future Phase 9 swap only touches this one file plus its
 * call site in `src/main/index.ts`.
 */

export const SESSION_EVENTS_FILENAME = "session-events.jsonl";

export function resolveSessionEventLogPath(userDataPath: string): string {
  return join(userDataPath, SESSION_EVENTS_FILENAME);
}

export interface SessionEventLog {
  append(event: SessionEvent): Promise<void>;
  readAll(): Promise<SessionEvent[]>;
}

export function createSessionEventLog(filePath: string): SessionEventLog {
  const writer = createEventLogWriter(filePath);
  return {
    append: (event: SessionEvent) => writer.append(event),
    readAll: async () => (await readEventLog(filePath)).events,
  };
}
