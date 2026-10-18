/**
 * Slug rules shared by `meetings.ts` and `session-store.ts` (kept in its own
 * module so those two never import each other). A "meeting" is the code/disk
 * name of what the UI calls a Thread (ADR-0042, ADR-0050), so `thread:*`
 * stays the live event log.
 */

import { join } from "node:path";

export const MEETING_DOCUMENT_FILENAME = "meeting.md";

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Same alphabet as profile slugs: it can never contain `.`, `/`, `\`, or be absolute or empty. */
export function isValidMeetingSlug(value: unknown): value is string {
  return typeof value === "string" && SLUG_PATTERN.test(value);
}

export function deriveMeetingSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** The meeting's folder; throws for any slug that could resolve outside `meetingsRoot`. */
export function meetingDir(meetingsRoot: string, slug: string): string {
  if (!isValidMeetingSlug(slug)) {
    throw new Error(`meetings: invalid meeting slug: ${JSON.stringify(slug)}`);
  }
  return join(meetingsRoot, slug);
}

export function meetingDocumentPath(meetingsRoot: string, slug: string): string {
  return join(meetingDir(meetingsRoot, slug), MEETING_DOCUMENT_FILENAME);
}
