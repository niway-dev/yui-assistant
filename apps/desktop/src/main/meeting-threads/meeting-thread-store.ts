import { randomUUID } from "node:crypto";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import {
  readRevisioned,
  writeAtomicRevisioned,
} from "@invisible-assistant/overlay-core/atomic-file";
import {
  readSessionMetadata,
  setSessionThread,
  type SessionMetadata,
} from "@invisible-assistant/overlay-core/session-store";
import {
  applyThreadEdit,
  isMeetingThreadId,
  newMeetingThread,
  sanitizeMeetingThread,
  threadCitesSession,
  type CreateMeetingThreadInput,
  type MeetingThread,
  type MeetingThreadResult,
  type ProfileDefaultThreads,
  type ThreadEdit,
} from "@shared/types";

export const MEETING_THREAD_FILENAME = "thread.json";
export const PROFILE_DEFAULT_THREADS_FILENAME = "profile-default-threads.json";

/** Bump when the file's shape changes. */
const FILE_VERSION = 1;

export interface MeetingThreadStoreDeps {
  /** `<userData>/meeting-threads`: one folder per thread, plus the profile shortcuts file. */
  threadsRoot: string;
  sessionsRoot: string;
  /** The running session, whose thread is fixed until it ends. */
  currentSessionId: () => string | null;
  /** Injectable for deterministic tests. */
  now?: () => number;
  newId?: () => string;
}

function isEnoent(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: unknown }).code === "ENOENT"
  );
}

/**
 * Meeting threads on disk (ADR-0050): `<threadsRoot>/<threadId>/thread.json`,
 * one atomic, revisioned JSON file per thread, and one small
 * `profile-default-threads.json` mapping a profile to the thread it
 * preselects.
 *
 * Session membership is not here: it is `threadId` on the session's own
 * `session.json` (`setSessionThread`), so assigning a call is one atomic
 * write and a call can never be in two threads.
 *
 * Every operation runs on one queue: they are read-modify-write over small
 * files, and two quick clicks must not overwrite each other. Traffic is a
 * person clicking, so one queue for the whole store costs nothing.
 */
export class MeetingThreadStore {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: MeetingThreadStoreDeps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  private newId(): string {
    return this.deps.newId?.() ?? randomUUID();
  }

  /** Every readable thread, most recently changed first. */
  list(): Promise<MeetingThread[]> {
    return this.enqueue(() => this.listUnqueued());
  }

  get(threadId: string): Promise<MeetingThread | null> {
    return this.enqueue(async () => (await this.load(threadId))?.thread ?? null);
  }

  create(input: CreateMeetingThreadInput): Promise<MeetingThreadResult<MeetingThread>> {
    return this.enqueue(async () => {
      const created = newMeetingThread(`t-${this.newId()}`, input, this.now());
      if (!created.ok) return created;
      await this.save(created.value, null);
      return created;
    });
  }

  edit(threadId: string, edit: ThreadEdit): Promise<MeetingThreadResult<MeetingThread>> {
    return this.enqueue(async () => {
      const loaded = await this.load(threadId);
      if (!loaded) return notFound("That thread no longer exists.");
      const next = applyThreadEdit(loaded.thread, edit, this.now(), () => `i-${this.newId()}`);
      if (!next.ok) return next;
      await this.save(next.value, loaded.revision);
      return next;
    });
  }

  /**
   * Puts a session in a thread, moves it, or takes it out with `null`.
   * Refused while the session is running, and refused when its current
   * thread's memory cites it as a source: moving it would leave that memory
   * pointing at a call outside the thread (spec §3 defers that lifecycle).
   */
  assignSession(
    sessionId: string,
    threadId: string | null,
  ): Promise<MeetingThreadResult<SessionMetadata>> {
    return this.enqueue(async () => {
      if (this.deps.currentSessionId() === sessionId) {
        return {
          ok: false,
          error: {
            kind: "session-active",
            message: "This call is still running. Its thread can change after it ends.",
          },
        };
      }
      const metadata = await readSessionMetadata(this.deps.sessionsRoot, sessionId);
      if (!metadata) return notFound("That call no longer exists.");
      const currentThreadId = metadata.threadId ?? null;
      if (currentThreadId === threadId) return { ok: true, value: metadata };
      if (threadId !== null && !(await this.load(threadId))) {
        return notFound("That thread no longer exists.");
      }
      if (currentThreadId !== null) {
        const current = await this.load(currentThreadId);
        if (current && threadCitesSession(current.thread, sessionId)) {
          return {
            ok: false,
            error: {
              kind: "has-memory",
              message: `Commitments, decisions or proposals in "${current.thread.name}" come from this call, so it stays there.`,
            },
          };
        }
      }
      return {
        ok: true,
        value: await setSessionThread(this.deps.sessionsRoot, sessionId, threadId),
      };
    });
  }

  /**
   * The preparation a session starting in this thread takes with it, or
   * `null` when the thread does not exist. Read only: the draft is cleared by
   * {@link clearPreparation} after the session is saved, so a failed Start
   * never loses it (spec §12).
   */
  readPreparation(threadId: string): Promise<string | null> {
    return this.enqueue(async () => (await this.load(threadId))?.thread.preparation ?? null);
  }

  /** Clears the draft only if it is still exactly what moved; text typed since stays. */
  clearPreparation(threadId: string, moved: string): Promise<boolean> {
    return this.enqueue(async () => {
      const loaded = await this.load(threadId);
      if (!loaded || loaded.thread.preparation !== moved || moved === "") return false;
      await this.save(
        { ...loaded.thread, preparation: "", updatedAt: this.now() },
        loaded.revision,
      );
      return true;
    });
  }

  /** Profile → thread shortcuts, dropping any whose thread no longer exists. */
  getProfileDefaults(): Promise<ProfileDefaultThreads> {
    return this.enqueue(async () => {
      const { defaults } = await this.loadDefaults();
      const existing = new Set((await this.listUnqueued()).map((thread) => thread.id));
      return Object.fromEntries(
        Object.entries(defaults).filter(([, threadId]) => existing.has(threadId)),
      );
    });
  }

  setProfileDefault(
    profileSlug: string,
    threadId: string | null,
  ): Promise<MeetingThreadResult<ProfileDefaultThreads>> {
    return this.enqueue(async () => {
      if (threadId !== null && !(await this.load(threadId))) {
        return notFound("That thread no longer exists.");
      }
      const { defaults, revision } = await this.loadDefaults();
      const next = { ...defaults };
      if (threadId === null) delete next[profileSlug];
      else next[profileSlug] = threadId;
      await writeAtomicRevisioned(
        join(this.deps.threadsRoot, PROFILE_DEFAULT_THREADS_FILENAME),
        `${JSON.stringify({ version: FILE_VERSION, defaults: next }, null, 2)}\n`,
        revision,
      );
      return { ok: true, value: next };
    });
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async listUnqueued(): Promise<MeetingThread[]> {
    let entries;
    try {
      entries = await readdir(this.deps.threadsRoot, { withFileTypes: true });
    } catch (error) {
      if (isEnoent(error)) return [];
      throw error;
    }
    const threads: MeetingThread[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !isMeetingThreadId(entry.name)) continue;
      const loaded = await this.load(entry.name);
      if (loaded) threads.push(loaded.thread);
    }
    threads.sort((a, b) => b.updatedAt - a.updatedAt);
    return threads;
  }

  private path(threadId: string): string {
    return join(this.deps.threadsRoot, threadId, MEETING_THREAD_FILENAME);
  }

  private async load(
    threadId: string,
  ): Promise<{ thread: MeetingThread; revision: string } | null> {
    if (!isMeetingThreadId(threadId)) return null;
    const existing = await readRevisioned(this.path(threadId));
    if (!existing) return null;
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(existing.content);
    } catch {
      return null;
    }
    const file = parsed as { version?: unknown; thread?: unknown } | null;
    if (file?.version !== FILE_VERSION) return null;
    const thread = sanitizeMeetingThread(file.thread);
    // A folder renamed by hand must not let one file speak for another id.
    if (!thread || thread.id !== threadId) return null;
    return { thread, revision: existing.revision };
  }

  private async save(thread: MeetingThread, expectedRevision: string | null): Promise<void> {
    await writeAtomicRevisioned(
      this.path(thread.id),
      `${JSON.stringify({ version: FILE_VERSION, thread }, null, 2)}\n`,
      expectedRevision,
    );
  }

  private async loadDefaults(): Promise<{
    defaults: ProfileDefaultThreads;
    revision: string | null;
  }> {
    const existing = await readRevisioned(
      join(this.deps.threadsRoot, PROFILE_DEFAULT_THREADS_FILENAME),
    );
    if (!existing) return { defaults: {}, revision: null };
    try {
      const parsed = JSON.parse(existing.content) as { defaults?: unknown };
      const defaults: ProfileDefaultThreads = {};
      if (typeof parsed.defaults === "object" && parsed.defaults !== null) {
        for (const [slug, threadId] of Object.entries(parsed.defaults)) {
          if (isMeetingThreadId(threadId)) defaults[slug] = threadId;
        }
      }
      return { defaults, revision: existing.revision };
    } catch {
      return { defaults: {}, revision: existing.revision };
    }
  }
}

function notFound(message: string): { ok: false; error: { kind: "not-found"; message: string } } {
  return { ok: false, error: { kind: "not-found", message } };
}
