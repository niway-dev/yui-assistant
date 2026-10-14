/**
 * The session checklist's wire shapes: what main hands every window, and the
 * runtime guards for what a renderer may send back.
 *
 * The checklist belongs to one session ("they stay with this call"): the
 * profile's lines seed it, and ticking or adding afterwards never touches the
 * profile. Main owns the state; every window only reads it and asks for
 * changes.
 */

/** Where an item came from: a line of the profile's checklist, or a reminder added during the call. */
export const CHECKLIST_ITEM_SOURCES = ["profile", "session"] as const;

export type ChecklistItemSource = (typeof CHECKLIST_ITEM_SOURCES)[number];

export interface ChecklistItem {
  /** Stable for the life of the session: ticking never changes it, and a restart reads it back. */
  id: string;
  text: string;
  done: boolean;
  source: ChecklistItemSource;
}

/** Also the broadcast payload of `checklist:changed`, so a window can tell whose list it got. */
export interface SessionChecklistSnapshot {
  sessionId: string;
  items: ChecklistItem[];
}

/** A reminder is a line to bring up, not a document; longer text is cut, not rejected. */
export const CHECKLIST_TEXT_MAX_LENGTH = 500;

/** A session folder can only ever hold so many reminders; past this, `add` is refused. */
export const CHECKLIST_MAX_ITEMS = 200;

function isNonEmptyString(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= maxLength;
}

/**
 * Session ids are folder names (`<sessionsRoot>/<sessionId>`), so one that
 * could climb out of the sessions root must never get past the boundary.
 */
export function isChecklistSessionId(value: unknown): value is string {
  return (
    isNonEmptyString(value, 200) &&
    /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value) &&
    !value.includes("..")
  );
}

export function isChecklistItemId(value: unknown): value is string {
  return isNonEmptyString(value, 100);
}

/** Trims and caps a reminder; `null` when nothing is left to add. */
export function normalizeChecklistText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  return trimmed.slice(0, CHECKLIST_TEXT_MAX_LENGTH).trimEnd();
}

export function isChecklistItem(value: unknown): value is ChecklistItem {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  return (
    isChecklistItemId(item.id) &&
    typeof item.text === "string" &&
    typeof item.done === "boolean" &&
    (item.source === "profile" || item.source === "session")
  );
}

export function isSessionChecklistSnapshot(value: unknown): value is SessionChecklistSnapshot {
  if (typeof value !== "object" || value === null) return false;
  const snapshot = value as Record<string, unknown>;
  return (
    typeof snapshot.sessionId === "string" &&
    Array.isArray(snapshot.items) &&
    snapshot.items.every(isChecklistItem)
  );
}
