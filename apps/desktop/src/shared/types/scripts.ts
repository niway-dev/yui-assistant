/**
 * A script as the renderer sees it (ADR-0090): an app-wide Markdown document
 * the person reads during a session and the model never reads. `filename` is
 * the id every `scripts:*` call takes, never a path.
 */
export interface ScriptDto {
  /** `<title>.md`. */
  filename: string;
  title: string;
  content: string;
  /** The fingerprint an edit sends back as `expectedRevision`. */
  revision: string;
  /** Epoch ms of the last open, create or edit; most recent first in every list. */
  lastUsedAt: number;
}

export interface SaveScriptInput {
  /** `null` creates a script; a filename edits that one (and renames it when the title changed). */
  filename: string | null;
  /** Becomes the filename; a taken name gets ` (2)`, ` (3)`… instead of an error. */
  title: string;
  content: string;
  /** The revision the editor read; `null` when creating. */
  expectedRevision: string | null;
}

export interface DeleteScriptInput {
  filename: string;
  /** The renderer asked the person first. Anything but `true` is refused. */
  confirmed: boolean;
}

export const SCRIPT_OPERATION_ERROR_KINDS = ["invalid", "not-found", "revision-conflict"] as const;
export type ScriptOperationErrorKind = (typeof SCRIPT_OPERATION_ERROR_KINDS)[number];

/**
 * Every mutating `scripts:*` call answers with this instead of throwing, so a
 * revision conflict's `current` reaches the dialog intact (the same shape as
 * `ProfileOperationResult`).
 */
export type ScriptOperationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: { kind: ScriptOperationErrorKind; message: string }; current?: T };
