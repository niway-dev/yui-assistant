/**
 * Meeting threads (ADR-0048, ADR-0050; spec
 * `docs/specs/2026-10-16-profiles-threads-and-session-launch.md`): the wire
 * shapes, the runtime guards for what a renderer may send, and the pure edit
 * rules both main's store and the renderer test fake apply.
 *
 * Named "meeting thread" in code, IPC and on disk because `thread` already
 * means the live session's event log (`thread.ts`, `thread:*` channels). The
 * UI says "thread".
 *
 * A thread owns its name, an optional default profile (a launch shortcut,
 * never ownership), a preparation draft for the next call, and its reviewed
 * memory: open commitments, reviewed decisions and proposals pending review.
 * Session membership is *not* stored here: it is `threadId` on each
 * session's own `session.json`, so a session can belong to zero or one
 * thread by construction.
 */

/** A commitment someone made; open until a person resolves it. */
export interface ThreadCommitment {
  id: string;
  text: string;
  /** The session it came from, when one is named. */
  sourceSessionId: string | null;
  createdAt: number;
  status: "open" | "resolved";
  /** Set when a person pressed Resolve; cleared by Undo. */
  resolvedAt?: number;
}

/** A confirmed outcome: written by a person, directly or by accepting a proposal. */
export interface ThreadDecision {
  id: string;
  text: string;
  sourceSessionId: string | null;
  createdAt: number;
  /** `proposal` when a person accepted a proposal into this decision. */
  origin: "manual" | "proposal";
}

/** Discussed, not decided. Never shown as a decision until a person accepts it. */
export interface ThreadProposal {
  id: string;
  text: string;
  sourceSessionId: string | null;
  createdAt: number;
}

export interface MeetingThread {
  id: string;
  name: string;
  /** The profile Continue thread preselects; `null` uses the quick call's help. */
  defaultProfileSlug: string | null;
  /** What to bring up next time; moves into the next session at Start. */
  preparation: string;
  commitments: ThreadCommitment[];
  decisions: ThreadDecision[];
  proposals: ThreadProposal[];
  createdAt: number;
  updatedAt: number;
}

export const THREAD_ITEM_KINDS = ["commitment", "decision", "proposal"] as const;
export type ThreadItemKind = (typeof THREAD_ITEM_KINDS)[number];

export const THREAD_NAME_MAX_LENGTH = 120;
export const THREAD_ITEM_TEXT_MAX_LENGTH = 500;
export const THREAD_PREPARATION_MAX_LENGTH = 10_000;
/** Per list; past this, adding is refused rather than growing a file without bound. */
export const THREAD_MAX_ITEMS = 500;

/** Every change a renderer may ask of one thread. */
export type ThreadEdit =
  | { type: "rename"; name: string }
  | { type: "set-default-profile"; profileSlug: string | null }
  | { type: "set-preparation"; text: string }
  | { type: "add-item"; kind: ThreadItemKind; text: string; sourceSessionId: string | null }
  | { type: "resolve-commitment"; itemId: string }
  | { type: "reopen-commitment"; itemId: string }
  | { type: "accept-proposal"; itemId: string }
  | { type: "dismiss-proposal"; itemId: string };

export interface CreateMeetingThreadInput {
  name: string;
  defaultProfileSlug: string | null;
}

export const MEETING_THREAD_ERROR_KINDS = [
  /** Malformed input: an empty name, an unknown edit, an oversized text. */
  "invalid",
  /** The thread, session or item does not exist. */
  "not-found",
  /** The session is the source of memory in its current thread; moving it would orphan that memory (spec §3). */
  "has-memory",
  /** The session is still running; its thread is fixed until it ends. */
  "session-active",
] as const;
export type MeetingThreadErrorKind = (typeof MEETING_THREAD_ERROR_KINDS)[number];

export interface MeetingThreadError {
  kind: MeetingThreadErrorKind;
  message: string;
}

export type MeetingThreadResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: MeetingThreadError };

/** Profile slug → the thread it preselects. A launch shortcut, never membership. */
export type ProfileDefaultThreads = Record<string, string>;

/** Thread ids and item ids become folder names and array keys; nothing that could climb out. */
export function isMeetingThreadId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 100 &&
    /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(value)
  );
}

/** Trims and caps; `null` when nothing is left. */
export function normalizeThreadText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  return trimmed.slice(0, maxLength).trimEnd();
}

function isNullableString(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && value.length <= 200);
}

export function isThreadEdit(value: unknown): value is ThreadEdit {
  if (typeof value !== "object" || value === null) return false;
  const edit = value as Record<string, unknown>;
  switch (edit.type) {
    case "rename":
      return typeof edit.name === "string";
    case "set-default-profile":
      return isNullableString(edit.profileSlug);
    case "set-preparation":
      return typeof edit.text === "string" && edit.text.length <= THREAD_PREPARATION_MAX_LENGTH;
    case "add-item":
      return (
        THREAD_ITEM_KINDS.includes(edit.kind as ThreadItemKind) &&
        typeof edit.text === "string" &&
        isNullableString(edit.sourceSessionId)
      );
    case "resolve-commitment":
    case "reopen-commitment":
    case "accept-proposal":
    case "dismiss-proposal":
      return isMeetingThreadId(edit.itemId);
    default:
      return false;
  }
}

export function isCreateMeetingThreadInput(value: unknown): value is CreateMeetingThreadInput {
  if (typeof value !== "object" || value === null) return false;
  const input = value as Record<string, unknown>;
  return typeof input.name === "string" && isNullableString(input.defaultProfileSlug);
}

export function newMeetingThread(
  id: string,
  input: CreateMeetingThreadInput,
  now: number,
): MeetingThreadResult<MeetingThread> {
  const name = normalizeThreadText(input.name, THREAD_NAME_MAX_LENGTH);
  if (name === null) return invalid("A thread needs a name.");
  return {
    ok: true,
    value: {
      id,
      name,
      defaultProfileSlug: input.defaultProfileSlug,
      preparation: "",
      commitments: [],
      decisions: [],
      proposals: [],
      createdAt: now,
      updatedAt: now,
    },
  };
}

function invalid(message: string): { ok: false; error: MeetingThreadError } {
  return { ok: false, error: { kind: "invalid", message } };
}

function notFound(message: string): { ok: false; error: MeetingThreadError } {
  return { ok: false, error: { kind: "not-found", message } };
}

/**
 * Applies one edit to a thread and returns the next thread — pure, so main's
 * store and the renderer's test fake follow the same rules.
 *
 * The rules the spec cares about live here: Resolve is an explicit human edit
 * with a timestamp and an Undo (`reopen-commitment`); a proposal only becomes
 * a decision through `accept-proposal`; dismissing a proposal removes only
 * the proposal.
 */
export function applyThreadEdit(
  thread: MeetingThread,
  edit: ThreadEdit,
  now: number,
  newItemId: () => string,
): MeetingThreadResult<MeetingThread> {
  const next = (patch: Partial<MeetingThread>): MeetingThreadResult<MeetingThread> => ({
    ok: true,
    value: { ...thread, ...patch, updatedAt: now },
  });

  switch (edit.type) {
    case "rename": {
      const name = normalizeThreadText(edit.name, THREAD_NAME_MAX_LENGTH);
      return name === null ? invalid("A thread needs a name.") : next({ name });
    }
    case "set-default-profile":
      return next({ defaultProfileSlug: edit.profileSlug });
    case "set-preparation":
      return next({ preparation: edit.text.slice(0, THREAD_PREPARATION_MAX_LENGTH) });
    case "add-item": {
      const text = normalizeThreadText(edit.text, THREAD_ITEM_TEXT_MAX_LENGTH);
      if (text === null) return invalid("An item needs some text.");
      const base = { id: newItemId(), text, sourceSessionId: edit.sourceSessionId, createdAt: now };
      if (edit.kind === "commitment") {
        if (thread.commitments.length >= THREAD_MAX_ITEMS) return invalid("Too many commitments.");
        return next({ commitments: [...thread.commitments, { ...base, status: "open" }] });
      }
      if (edit.kind === "decision") {
        if (thread.decisions.length >= THREAD_MAX_ITEMS) return invalid("Too many decisions.");
        return next({ decisions: [...thread.decisions, { ...base, origin: "manual" }] });
      }
      if (thread.proposals.length >= THREAD_MAX_ITEMS) return invalid("Too many proposals.");
      return next({ proposals: [...thread.proposals, base] });
    }
    case "resolve-commitment":
    case "reopen-commitment": {
      const found = thread.commitments.find((item) => item.id === edit.itemId);
      if (!found) return notFound("That commitment no longer exists.");
      const commitments = thread.commitments.map((item): ThreadCommitment => {
        if (item.id !== edit.itemId) return item;
        if (edit.type === "resolve-commitment")
          return { ...item, status: "resolved", resolvedAt: now };
        const { resolvedAt: _resolvedAt, ...open } = item;
        return { ...open, status: "open" };
      });
      return next({ commitments });
    }
    case "accept-proposal": {
      const proposal = thread.proposals.find((item) => item.id === edit.itemId);
      if (!proposal) return notFound("That proposal no longer exists.");
      if (thread.decisions.length >= THREAD_MAX_ITEMS) return invalid("Too many decisions.");
      return next({
        proposals: thread.proposals.filter((item) => item.id !== edit.itemId),
        decisions: [
          ...thread.decisions,
          {
            id: proposal.id,
            text: proposal.text,
            sourceSessionId: proposal.sourceSessionId,
            createdAt: now,
            origin: "proposal",
          },
        ],
      });
    }
    case "dismiss-proposal": {
      if (!thread.proposals.some((item) => item.id === edit.itemId)) {
        return notFound("That proposal no longer exists.");
      }
      return next({ proposals: thread.proposals.filter((item) => item.id !== edit.itemId) });
    }
  }
}

/** Whether any of the thread's memory names this session as its source. */
export function threadCitesSession(thread: MeetingThread, sessionId: string): boolean {
  return [...thread.commitments, ...thread.decisions, ...thread.proposals].some(
    (item) => item.sourceSessionId === sessionId,
  );
}

/** Commitments still open: what "N open" counts. */
export function openCommitmentCount(thread: MeetingThread): number {
  return thread.commitments.filter((item) => item.status === "open").length;
}

/**
 * Reads a parsed thread file back, dropping anything malformed. `null` when
 * the file is not a thread at all. A hand-edited or half-written file must
 * never reach a renderer as a thread it cannot draw.
 */
export function sanitizeMeetingThread(raw: unknown): MeetingThread | null {
  if (typeof raw !== "object" || raw === null) return null;
  const file = raw as Record<string, unknown>;
  if (!isMeetingThreadId(file.id)) return null;
  const name = normalizeThreadText(file.name, THREAD_NAME_MAX_LENGTH);
  if (name === null) return null;
  const num = (value: unknown): number =>
    typeof value === "number" && Number.isFinite(value) ? value : 0;
  const source = (value: unknown): string | null => (typeof value === "string" ? value : null);
  const list = (value: unknown): Record<string, unknown>[] =>
    Array.isArray(value)
      ? value.filter(
          (item): item is Record<string, unknown> =>
            typeof item === "object" &&
            item !== null &&
            isMeetingThreadId((item as Record<string, unknown>).id) &&
            normalizeThreadText(
              (item as Record<string, unknown>).text,
              THREAD_ITEM_TEXT_MAX_LENGTH,
            ) !== null,
        )
      : [];
  const text = (item: Record<string, unknown>): string =>
    normalizeThreadText(item.text, THREAD_ITEM_TEXT_MAX_LENGTH) ?? "";

  return {
    id: file.id,
    name,
    defaultProfileSlug:
      typeof file.defaultProfileSlug === "string" ? file.defaultProfileSlug : null,
    preparation:
      typeof file.preparation === "string"
        ? file.preparation.slice(0, THREAD_PREPARATION_MAX_LENGTH)
        : "",
    commitments: list(file.commitments).map((item) => ({
      id: item.id as string,
      text: text(item),
      sourceSessionId: source(item.sourceSessionId),
      createdAt: num(item.createdAt),
      status: item.status === "resolved" ? "resolved" : "open",
      ...(item.status === "resolved" && typeof item.resolvedAt === "number"
        ? { resolvedAt: item.resolvedAt }
        : {}),
    })),
    decisions: list(file.decisions).map((item) => ({
      id: item.id as string,
      text: text(item),
      sourceSessionId: source(item.sourceSessionId),
      createdAt: num(item.createdAt),
      origin: item.origin === "proposal" ? "proposal" : "manual",
    })),
    proposals: list(file.proposals).map((item) => ({
      id: item.id as string,
      text: text(item),
      sourceSessionId: source(item.sourceSessionId),
      createdAt: num(item.createdAt),
    })),
    createdAt: num(file.createdAt),
    updatedAt: num(file.updatedAt),
  };
}
