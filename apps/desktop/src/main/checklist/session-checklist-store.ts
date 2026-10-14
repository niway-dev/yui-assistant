import { randomUUID } from "node:crypto";
import { join } from "node:path";
import {
  readRevisioned,
  writeAtomicRevisioned,
} from "@invisible-assistant/overlay-core/atomic-file";
import { readChecklist } from "@invisible-assistant/overlay-core/profile";
import { readSessionMetadata, sessionDir } from "@invisible-assistant/overlay-core/session-store";
import {
  CHECKLIST_MAX_ITEMS,
  isChecklistItem,
  normalizeChecklistText,
  type ChecklistItem,
} from "@shared/types";

export const SESSION_CHECKLIST_FILENAME = "checklist.json";

/** Bump when the file's shape changes; an unknown version is treated as unreadable and re-seeded. */
const FILE_VERSION = 1;

export interface SessionChecklistStoreDeps {
  sessionsRoot: string;
  profilesRoot: string;
}

/**
 * Drops anything in a parsed file that is not a well-formed item, trims and
 * caps the text, and keeps the first of any repeated id. A hand-edited or
 * half-written file must never reach a renderer as a list it cannot draw.
 * `null` when the file is not a checklist at all (so the caller re-seeds).
 */
export function sanitizeChecklistFile(raw: unknown): ChecklistItem[] | null {
  if (typeof raw !== "object" || raw === null) return null;
  const file = raw as { version?: unknown; items?: unknown };
  if (file.version !== FILE_VERSION || !Array.isArray(file.items)) return null;
  const seen = new Set<string>();
  const items: ChecklistItem[] = [];
  for (const candidate of file.items) {
    if (!isChecklistItem(candidate) || seen.has(candidate.id)) continue;
    const text = normalizeChecklistText(candidate.text);
    if (text === null) continue;
    seen.add(candidate.id);
    items.push({ id: candidate.id, text, done: candidate.done, source: candidate.source });
  }
  return items.slice(0, CHECKLIST_MAX_ITEMS);
}

/**
 * One session's checklist, kept in `<sessionDir>/checklist.json`.
 *
 * The profile's lines seed it the first time anything reads it (the profile
 * editor is locked while a session runs, so that is the checklist the call
 * started with), and from then on the file is the only truth: ticking an item
 * or adding a reminder writes here and never to the profile ("they stay with
 * this call"). Item ids are the profile's own content-addressed ids prefixed
 * `p-`, and `s-<uuid>` for a reminder, so an id never changes after it exists
 * and a re-read after a restart finds the same rows.
 *
 * Reads and writes of one session are serialised, because toggle and add are
 * read-modify-write over a file and two quick clicks must not overwrite each
 * other. Writes are atomic (temp file + rename), like every other store.
 */
export class SessionChecklistStore {
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(private readonly deps: SessionChecklistStoreDeps) {}

  /** `null` when the session does not exist. */
  get(sessionId: string): Promise<ChecklistItem[] | null> {
    return this.enqueue(sessionId, async () => (await this.load(sessionId))?.items ?? null);
  }

  /** Flips one item. An unknown id changes nothing; the list is returned either way. */
  toggle(sessionId: string, itemId: string): Promise<ChecklistItem[] | null> {
    return this.enqueue(sessionId, async () => {
      const loaded = await this.load(sessionId);
      if (!loaded) return null;
      const items = loaded.items.map((item) =>
        item.id === itemId ? { ...item, done: !item.done } : item,
      );
      if (items.some((item, index) => item !== loaded.items[index])) {
        await this.save(sessionId, items, loaded.revision);
      }
      return items;
    });
  }

  /** Appends a reminder at the end. Blank text, or a full list, changes nothing. */
  add(sessionId: string, rawText: string): Promise<ChecklistItem[] | null> {
    return this.enqueue(sessionId, async () => {
      const loaded = await this.load(sessionId);
      if (!loaded) return null;
      const text = normalizeChecklistText(rawText);
      if (text === null || loaded.items.length >= CHECKLIST_MAX_ITEMS) return loaded.items;
      const items = [
        ...loaded.items,
        { id: `s-${randomUUID()}`, text, done: false, source: "session" as const },
      ];
      await this.save(sessionId, items, loaded.revision);
      return items;
    });
  }

  private enqueue<T>(sessionId: string, task: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(sessionId) ?? Promise.resolve();
    const next = previous.then(task, task);
    // The chain must survive a failed task, and must not keep the map growing.
    const tail = next.catch(() => undefined);
    this.queues.set(sessionId, tail);
    void tail.then(() => {
      if (this.queues.get(sessionId) === tail) this.queues.delete(sessionId);
    });
    return next;
  }

  private path(sessionId: string): string {
    return join(sessionDir(this.deps.sessionsRoot, sessionId), SESSION_CHECKLIST_FILENAME);
  }

  private async load(
    sessionId: string,
  ): Promise<{ items: ChecklistItem[]; revision: string | null } | null> {
    const metadata = await readSessionMetadata(this.deps.sessionsRoot, sessionId);
    if (!metadata) return null;

    const existing = await readRevisioned(this.path(sessionId));
    if (existing) {
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(existing.content);
      } catch {
        // Unreadable: falls through to a fresh seed below.
      }
      const items = sanitizeChecklistFile(parsed);
      if (items) return { items, revision: existing.revision };
    }

    const profileItems = await readChecklist(this.deps.profilesRoot, metadata.profileSlug).then(
      (document) => document.items,
      () => [],
    );
    const seeded: ChecklistItem[] = profileItems.map((item) => ({
      id: `p-${item.id}`,
      text: normalizeChecklistText(item.text) ?? item.text,
      done: false,
      source: "profile" as const,
    }));
    const revision = await this.save(sessionId, seeded, existing?.revision ?? null);
    return { items: seeded, revision };
  }

  private async save(
    sessionId: string,
    items: ChecklistItem[],
    expectedRevision: string | null,
  ): Promise<string> {
    const content = `${JSON.stringify({ version: FILE_VERSION, items }, null, 2)}\n`;
    const { revision } = await writeAtomicRevisioned(
      this.path(sessionId),
      content,
      expectedRevision,
    );
    return revision;
  }
}
