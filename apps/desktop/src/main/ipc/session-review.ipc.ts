import { stat } from "node:fs/promises";
import { join } from "node:path";
import {
  readRevisioned,
  writeAtomicRevisioned,
} from "@invisible-assistant/overlay-core/atomic-file";
import { isValidSessionId, sessionDir } from "@invisible-assistant/overlay-core/session-store";
import { ipcMain } from "electron";
import {
  IPC_CHANNELS,
  emptySessionReview,
  type SessionReview,
  type SessionReviewPatch,
} from "@shared/types";

/** `sessions/<id>/review.json`. */
export const SESSION_REVIEW_FILENAME = "review.json";

/** Longest corrected text a patch may carry; a transcript segment is a few sentences at most. */
const MAX_EDITED_TEXT_LENGTH = 10_000;
const MAX_KEY_LENGTH = 64;

export interface RegisterSessionReviewIpcOptions {
  sessionsRoot: string;
}

/**
 * A person's corrections to a stored call's transcript (Call replay: "Mark as
 * wrong", "Edit text"). They live in a sidecar `review.json` so `events.jsonl`
 * is never rewritten. The renderer sends a session id and a segment key, never
 * a path; writes are atomic (temp file + rename) and serialized per call, so
 * two quick clicks never drop one another's change.
 */
export function registerSessionReviewIpc(options: RegisterSessionReviewIpcOptions): void {
  const { sessionsRoot } = options;
  const queues = new Map<string, Promise<unknown>>();

  const serialized = <T>(sessionId: string, work: () => Promise<T>): Promise<T> => {
    const previous = queues.get(sessionId) ?? Promise.resolve();
    const next = previous.then(work, work);
    queues.set(
      sessionId,
      next.catch(() => {}),
    );
    return next;
  };

  ipcMain.handle(IPC_CHANNELS.sessionReviewGet, async (_event, rawId: unknown) => {
    const sessionId = validateSessionId(rawId, IPC_CHANNELS.sessionReviewGet);
    return (await readReview(sessionsRoot, sessionId)).review;
  });

  ipcMain.handle(IPC_CHANNELS.sessionReviewPatch, async (_event, raw: unknown) => {
    const patch = validatePatch(raw);
    return serialized(patch.sessionId, async () => {
      const dir = sessionDir(sessionsRoot, patch.sessionId);
      const exists = await stat(dir).then(
        (info) => info.isDirectory(),
        () => false,
      );
      if (!exists) throw new Error(`session:review-patch: no stored session ${patch.sessionId}`);

      const { review, revision } = await readReview(sessionsRoot, patch.sessionId);
      const next = applyReviewPatch(review, patch);
      await writeAtomicRevisioned(
        join(dir, SESSION_REVIEW_FILENAME),
        `${JSON.stringify(next, null, 2)}\n`,
        revision,
      );
      return next;
    });
  });
}

/** The review after one patch; never mutates `review`. */
export function applyReviewPatch(review: SessionReview, patch: SessionReviewPatch): SessionReview {
  const flagged = { ...review.flagged };
  const edits = { ...review.edits };
  if (patch.flagged === true) flagged[patch.key] = true;
  if (patch.flagged === false) delete flagged[patch.key];
  if (typeof patch.editedText === "string") edits[patch.key] = patch.editedText;
  if (patch.editedText === null) delete edits[patch.key];
  return { version: 1, flagged, edits };
}

/** A stored call's review (flags and edits); the empty review when it has none. The recap reads its edits here. */
export async function readSessionReview(
  sessionsRoot: string,
  sessionId: string,
): Promise<SessionReview> {
  return (await readReview(sessionsRoot, sessionId)).review;
}

async function readReview(
  sessionsRoot: string,
  sessionId: string,
): Promise<{ review: SessionReview; revision: string | null }> {
  const read = await readRevisioned(
    join(sessionDir(sessionsRoot, sessionId), SESSION_REVIEW_FILENAME),
  );
  if (!read) return { review: emptySessionReview(), revision: null };
  return { review: parseReview(read.content), revision: read.revision };
}

/** A hand-edited or truncated file reads as empty rather than breaking the page. */
function parseReview(content: string): SessionReview {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return emptySessionReview();
  }
  const review = emptySessionReview();
  if (typeof parsed !== "object" || parsed === null) return review;
  const { flagged, edits } = parsed as { flagged?: unknown; edits?: unknown };
  if (typeof flagged === "object" && flagged !== null) {
    for (const [key, value] of Object.entries(flagged))
      if (value === true) review.flagged[key] = true;
  }
  if (typeof edits === "object" && edits !== null) {
    for (const [key, value] of Object.entries(edits))
      if (typeof value === "string") review.edits[key] = value;
  }
  return review;
}

function validateSessionId(raw: unknown, channel: string): string {
  if (!isValidSessionId(raw)) throw new Error(`${channel} expects a valid session id`);
  return raw;
}

function validatePatch(raw: unknown): SessionReviewPatch {
  const channel = IPC_CHANNELS.sessionReviewPatch;
  if (typeof raw !== "object" || raw === null) throw new Error(`${channel} expects a patch`);
  const { sessionId, key, flagged, editedText } = raw as Record<string, unknown>;
  const id = validateSessionId(sessionId, channel);
  if (typeof key !== "string" || key.length === 0 || key.length > MAX_KEY_LENGTH)
    throw new Error(`${channel} expects a segment key`);
  if (flagged !== undefined && typeof flagged !== "boolean")
    throw new Error(`${channel}: flagged must be a boolean`);
  if (
    editedText !== undefined &&
    editedText !== null &&
    (typeof editedText !== "string" || editedText.length > MAX_EDITED_TEXT_LENGTH)
  )
    throw new Error(`${channel}: editedText must be a string or null`);
  if (flagged === undefined && editedText === undefined)
    throw new Error(`${channel}: nothing to change`);
  return {
    sessionId: id,
    key,
    ...(flagged !== undefined ? { flagged } : {}),
    ...(editedText !== undefined ? { editedText: editedText as string | null } : {}),
  };
}
