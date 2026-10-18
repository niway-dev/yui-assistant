/**
 * Meetings (UI name: Thread) in v0 are a grouping only: a name and the calls
 * that point at it (ADR-0050). No memory, no notes. The folder is the source
 * of truth for the meeting itself; membership lives on each session as
 * `meetingSlug` (`session-store.ts`), never as a list here.
 *
 * ```
 * <meetingsRoot>/<slug>/meeting.md   — frontmatter `name`, `createdAt` (epoch ms); body empty for now
 * ```
 *
 * `createdAt` is kept as a frontmatter line the shared parser does not manage,
 * so it round-trips with any other unknown key. The slug is derived once at
 * creation and never changes; renaming only rewrites `name`.
 */

import { readdir, rm } from "node:fs/promises";
import type { Dirent } from "node:fs";
import { readRevisioned, writeAtomicRevisioned } from "./atomic-file";
import { parseFrontmatter, serializeFrontmatter } from "./frontmatter";
import {
  deriveMeetingSlug,
  isValidMeetingSlug,
  meetingDir,
  meetingDocumentPath,
} from "./meeting-slug";
import { listSessions, updateSessionMetadata } from "./session-store";

export { isValidMeetingSlug, deriveMeetingSlug } from "./meeting-slug";

export const MEETING_NAME_MAX_LENGTH = 120;

export interface Meeting {
  slug: string;
  name: string;
  /** Epoch ms. */
  createdAt: number;
  revision: string;
}

const CREATED_AT_PATTERN = /^createdAt:[ \t]?(\d+)\s*$/;

function isEnoent(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: unknown }).code === "ENOENT"
  );
}

function normalizeName(name: string): string {
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (trimmed.length === 0) {
    throw new Error("meetings: a meeting name cannot be empty");
  }
  if (trimmed.length > MEETING_NAME_MAX_LENGTH) {
    throw new Error(`meetings: a meeting name is at most ${MEETING_NAME_MAX_LENGTH} characters`);
  }
  // eslint-disable-next-line no-control-regex -- a newline would corrupt the frontmatter line
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    throw new Error("meetings: a meeting name cannot contain control characters or line breaks");
  }
  return trimmed;
}

export async function readMeeting(meetingsRoot: string, slug: string): Promise<Meeting | null> {
  const revisioned = await readRevisioned(meetingDocumentPath(meetingsRoot, slug));
  if (!revisioned) return null;
  const { frontmatter } = parseFrontmatter(revisioned.content);
  let createdAt = 0;
  for (const line of frontmatter.unknownLines) {
    const match = CREATED_AT_PATTERN.exec(line);
    if (match) createdAt = Number(match[1]);
  }
  const name = frontmatter.managed.name?.trim();
  return {
    slug,
    name: name && name.length > 0 ? name : slug,
    createdAt,
    revision: revisioned.revision,
  };
}

export async function meetingExists(meetingsRoot: string, slug: string): Promise<boolean> {
  if (!isValidMeetingSlug(slug)) return false;
  return (await readRevisioned(meetingDocumentPath(meetingsRoot, slug))) !== null;
}

/** Oldest first (`createdAt`, then slug) so the list is stable and a new thread lands at the end. Folders that are not valid slugs or have no `meeting.md` are skipped. */
export async function listMeetings(meetingsRoot: string): Promise<Meeting[]> {
  let entries: Dirent[];
  try {
    entries = await readdir(meetingsRoot, { withFileTypes: true });
  } catch (error) {
    if (isEnoent(error)) return [];
    throw error;
  }
  const meetings: Meeting[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !isValidMeetingSlug(entry.name)) continue;
    const meeting = await readMeeting(meetingsRoot, entry.name);
    if (meeting) meetings.push(meeting);
  }
  meetings.sort((a, b) => a.createdAt - b.createdAt || a.slug.localeCompare(b.slug));
  return meetings;
}

export interface CreateMeetingInput {
  name: string;
  /** Injectable for deterministic tests. */
  createdAt?: number;
}

/** Creates `<slug>/meeting.md`. A name whose slug is taken gets `-2`, `-3`, … so two threads can share a display name. */
export async function createMeeting(
  meetingsRoot: string,
  input: CreateMeetingInput,
): Promise<Meeting> {
  const name = normalizeName(input.name);
  const base = deriveMeetingSlug(name);
  if (base.length === 0) {
    throw new Error(`meetings: name ${JSON.stringify(input.name)} does not derive a usable slug`);
  }
  const createdAt = input.createdAt ?? Date.now();
  const content = serializeFrontmatter({
    managed: { name },
    unknownLines: [`createdAt: ${createdAt}`],
    body: "",
  });

  for (let n = 1; n < 1000; n += 1) {
    const slug = n === 1 ? base : `${base}-${n}`;
    try {
      // expectedRevision null = "must not exist": a collision surfaces as a mismatch, never an overwrite.
      await writeAtomicRevisioned(meetingDocumentPath(meetingsRoot, slug), content, null);
    } catch (error) {
      if (error instanceof Error && error.name === "RevisionMismatchError") continue;
      throw error;
    }
    const created = await readMeeting(meetingsRoot, slug);
    if (!created) throw new Error(`meetings: ${slug} could not be read back after creation`);
    return created;
  }
  throw new Error(`meetings: could not find a free slug for ${JSON.stringify(name)}`);
}

/** Rewrites `name` only; the slug and every other frontmatter line and the body are kept. */
export async function renameMeeting(
  meetingsRoot: string,
  slug: string,
  name: string,
): Promise<Meeting> {
  const nextName = normalizeName(name);
  const path = meetingDocumentPath(meetingsRoot, slug);
  const revisioned = await readRevisioned(path);
  if (!revisioned) throw new Error(`meetings: no meeting found at slug ${JSON.stringify(slug)}`);
  const parsed = parseFrontmatter(revisioned.content);
  await writeAtomicRevisioned(
    path,
    serializeFrontmatter({
      managed: { ...parsed.frontmatter.managed, name: nextName },
      unknownLines: parsed.frontmatter.unknownLines,
      body: parsed.body,
    }),
    revisioned.revision,
  );
  const renamed = await readMeeting(meetingsRoot, slug);
  if (!renamed) throw new Error(`meetings: ${slug} could not be read back after rename`);
  return renamed;
}

/**
 * Guarded delete. First sets `meetingSlug: null` on every session that points
 * at this meeting (through `updateSessionMetadata`, so every other field is
 * preserved), then removes ONLY the meeting folder. It never touches a
 * session's events, transcript or digest: deleting a thread must not delete a
 * call (ADR-0050).
 */
export async function deleteMeeting(
  meetingsRoot: string,
  sessionsRoot: string,
  slug: string,
  options: { confirmed: boolean },
): Promise<{ unassignedSessionIds: string[] }> {
  if (!options.confirmed) {
    throw new Error("meetings: deleteMeeting requires explicit confirmation (confirmed: true)");
  }
  const dir = meetingDir(meetingsRoot, slug);
  if (!(await meetingExists(meetingsRoot, slug))) {
    throw new Error(`meetings: no meeting found at slug ${JSON.stringify(slug)}`);
  }
  const unassignedSessionIds: string[] = [];
  for (const session of await listSessions(sessionsRoot)) {
    if (session.meetingSlug !== slug) continue;
    await updateSessionMetadata(sessionsRoot, session.sessionId, (current) => ({
      ...current,
      meetingSlug: null,
    }));
    unassignedSessionIds.push(session.sessionId);
  }
  await rm(dir, { recursive: true, force: false });
  return { unassignedSessionIds };
}
