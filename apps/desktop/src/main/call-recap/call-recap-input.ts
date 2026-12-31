import { join } from "node:path";
import { readRevisioned } from "@invisible-assistant/overlay-core/atomic-file";
import type { CallRecapInput } from "@invisible-assistant/overlay-core/call-recap-run";
import { listNotes } from "@invisible-assistant/overlay-core/profile";
import { sessionDir, type SessionMetadata } from "@invisible-assistant/overlay-core/session-store";
import {
  SESSION_CHECKLIST_FILENAME,
  sanitizeChecklistFile,
} from "../checklist/session-checklist-store";
import { readSessionReview } from "../ipc/session-review.ipc";
import { readSessionSpeakersAtDir } from "../session/session-speakers-store";

/**
 * What the recap reads besides the event log: the person's corrections
 * (`review.json` edits win over what the transcriber wrote), the session's
 * checklist as it stood at close (`checklist.json`, read as is: a call that
 * never opened its checklist has none, and reading here never seeds one), and
 * the profile's notes. Each piece that cannot be read is left out rather than
 * failing the recap.
 */
export async function loadCallRecapInput(
  deps: { sessionsRoot: string; profilesRoot: string },
  sessionId: string,
  metadata: SessionMetadata,
): Promise<CallRecapInput> {
  const [review, checklist, notes, speakers] = await Promise.all([
    readSessionReview(deps.sessionsRoot, sessionId).catch(() => null),
    readClosedChecklist(deps.sessionsRoot, sessionId),
    listNotes(deps.profilesRoot, metadata.profileSlug).catch(() => []),
    readSessionSpeakersAtDir(sessionDir(deps.sessionsRoot, sessionId)).catch(() => null),
  ]);
  return {
    edits: review?.edits ?? {},
    checklist,
    notes: notes.map((note) => ({ name: note.filename, content: note.content })),
    speakers,
  };
}

async function readClosedChecklist(
  sessionsRoot: string,
  sessionId: string,
): Promise<CallRecapInput["checklist"]> {
  try {
    const read = await readRevisioned(
      join(sessionDir(sessionsRoot, sessionId), SESSION_CHECKLIST_FILENAME),
    );
    if (!read) return [];
    const items = sanitizeChecklistFile(JSON.parse(read.content)) ?? [];
    return items.map((item) => ({ text: item.text, done: item.done }));
  } catch {
    return [];
  }
}
