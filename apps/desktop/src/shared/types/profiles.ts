/**
 * The IPC-facing shapes for the profile editor (`docs/execution-plan.md`
 * Phase 6). These are deliberately *not* the pure package's own types
 * (`@invisible-assistant/overlay-core/profile`) re-exported verbatim — a
 * small, explicit transport boundary between "what the pure package models"
 * and "what crosses the preload bridge" keeps the two free to evolve
 * independently, matching every other `DesktopApi` surface in this codebase.
 *
 * The checklist is transported as one multi-line bullet string (`text`),
 * not a structured item array: the pure package's stable, content-derived
 * ids (`checklist.ts`) are an internal payload-assembly concern (Phase 6's
 * pinning test exercises them directly at that layer); the editor UI only
 * needs a plain "one item per line" text box that mirrors `checklist.md`'s
 * own on-disk shape. `src/main/ipc/profiles.ipc.ts` is the one place that
 * converts between the two.
 */

import type { ProfileAudioSaving } from "./call-audio";

/**
 * "Quick call" is a session with no profile material. Every session, ask and
 * recap path in main is keyed by a profile folder, so the quick call runs on a
 * reserved, empty profile created on first use instead of a second session
 * shape. It is a real folder on disk but never a user-facing profile: the
 * renderer's `useProfiles` hides it from every list and count.
 */
export const QUICK_CALL_SLUG = "quick-call";
export const QUICK_CALL_NAME = "Quick call";

/**
 * The glyphs a profile can carry on its Home card (`icon:` in `profile.md`,
 * 2026-10-21). A short, fixed list rather than every lucide name: a profile
 * is a kind of conversation, and these are the kinds people name. The
 * renderer maps each to a lucide icon (`features/profiles/profile-icon.tsx`)
 * and draws the first one for a value it does not know — a hand-edited file
 * never breaks the card.
 */
export const PROFILE_ICONS = [
  "folder",
  "users",
  "briefcase",
  "graduation-cap",
  "presentation",
  "handshake",
  "message-circle",
  "code",
] as const;
export type ProfileIcon = (typeof PROFILE_ICONS)[number];
export const DEFAULT_PROFILE_ICON: ProfileIcon = "folder";

export function isProfileIcon(value: unknown): value is ProfileIcon {
  return typeof value === "string" && (PROFILE_ICONS as readonly string[]).includes(value);
}

/** The icon to draw for a stored value: the catalog's, or the default for one it does not know (or none). */
export function profileIconFor(value: string | undefined): ProfileIcon {
  return isProfileIcon(value) ? value : DEFAULT_PROFILE_ICON;
}

export interface ProfileSummaryDto {
  slug: string;
  name: string;
  confidential: boolean;
  model?: string;
  /** As stored in `profile.md`; may be a value outside {@link PROFILE_ICONS} when hand-edited. */
  icon?: string;
  /** How many `context/*.md` notes the profile holds; the Profiles list names it. */
  noteCount: number;
  /** Call-audio override; absent = `"default"` (follow the global switch). */
  audioSaving?: ProfileAudioSaving;
}

export interface ProfileDocumentDto {
  slug: string;
  name: string;
  confidential: boolean;
  model?: string;
  icon?: string;
  /** Call-audio override; absent = `"default"`. */
  audioSaving?: ProfileAudioSaving;
  instructions: string;
  /** Hand-written frontmatter lines this app doesn't manage — always sent back unchanged on the next write. */
  unknownFrontmatterLines: string[];
  revision: string;
}

export interface ProfileNoteDto {
  filename: string;
  content: string;
  revision: string;
}

export interface ProfileChecklistDto {
  /** One bullet line per item, e.g. `"- Ask about budget\n- Confirm timeline\n"` — the same shape `checklist.md` is written in. */
  text: string;
  revision: string | null;
}

export interface ProfileEditorSnapshotDto {
  document: ProfileDocumentDto;
  notes: ProfileNoteDto[];
  checklist: ProfileChecklistDto;
}

export const PROFILE_OPERATION_ERROR_KINDS = [
  /** `docs/execution-plan.md` Phase 8/9's own future hook — see `registerProfilesIpc`'s `isSessionActive` parameter. Always unreachable in this phase: nothing sets a session active yet. */
  "locked",
  /** Failed main-process validation — malformed input, an empty name, an invalid slug/filename. */
  "invalid",
  /** D30: "reads return a revision fingerprint; writes compare it with the current file and reject a mismatch." `current` on the result carries the on-disk value for reload/copy. */
  "revision-conflict",
  /** `createProfile` rejects an already-taken slug rather than disambiguating one (D30). */
  "collision",
  /** The profile (or note) no longer exists — e.g. deleted from another window or by hand. */
  "not-found",
] as const;
export type ProfileOperationErrorKind = (typeof PROFILE_OPERATION_ERROR_KINDS)[number];

export interface ProfileOperationError {
  kind: ProfileOperationErrorKind;
  message: string;
}

/**
 * Every profile-mutating IPC call returns this instead of throwing, so a
 * revision conflict's `current` value (the same shape `value` would have
 * been) reaches the renderer with full type safety — an editor's "keep my
 * draft, offer reload" flow reads directly off `current` without any
 * IPC-error-serialization fragility.
 */
export type ProfileOperationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: ProfileOperationError; current?: T };

export interface CreateProfileInput {
  name: string;
  confidential?: boolean;
  model?: string;
  icon?: string;
  /** Defaults to `BASE_INSTRUCTIONS` (main process) when omitted. */
  instructions?: string;
}

export interface UpdateProfileDocumentInput {
  slug: string;
  name: string;
  confidential: boolean;
  model?: string;
  icon?: string;
  audioSaving?: ProfileAudioSaving;
  instructions: string;
  unknownFrontmatterLines: string[];
  expectedRevision: string | null;
}

export interface UpdateProfileChecklistInput {
  slug: string;
  text: string;
  expectedRevision: string | null;
}

export interface UpdateProfileNoteInput {
  slug: string;
  filename: string;
  content: string;
  /** `null` both creates a new note and asserts one by that name does not already exist. */
  expectedRevision: string | null;
}

export interface DeleteProfileNoteInput {
  slug: string;
  filename: string;
  /** Must be `true` — the UI-level confirmation dialog lives in the profile editor; this is the flag that proves it ran. */
  confirmed: boolean;
}

export interface DeleteProfileInput {
  slug: string;
  confirmed: boolean;
}
