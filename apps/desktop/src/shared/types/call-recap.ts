/**
 * Call recaps (ADR-0082; spec `docs/specs/2026-10-24-call-audio-replay-and-recaps.md`,
 * "Recaps"): the structured recap of a closed call, generated after the
 * digest, one file per version under `sessions/<id>/recaps/v<N>.json`, with
 * every point citing the transcript segments it is based on.
 *
 * This is the contract main, preload and the Call replay page build against.
 * The file shape and its Zod schema live in
 * `@invisible-assistant/overlay-core/call-recap`; only types cross into this
 * file, so the renderer never bundles the schema.
 *
 * ## Evidence
 *
 * `evidence` ids are 1-based into the recap's own `segmentKeys`:
 * `segmentKeys[id - 1]` is a `speechSegmentKey` (`<t>:<speaker>`) into the
 * event log, so `t - startedAt` is the segment's `sessionMs` for a seek.
 * `marker_id` is 1-based into `markerKeys`, whose entries are an ask event's
 * `t` as a string. An id that resolves to nothing shows no chip.
 */
import type {
  CallRecapEngine,
  CallRecapFile,
  CallRecapState,
  CallRecapStatus,
  RecapActionItem,
  RecapBody,
  RecapChecklistEntry,
  RecapChecklistStatus,
  RecapDecision,
  RecapOpenItem,
  RecapOwner,
  RecapQuestion,
  UnstructuredRecapBody,
} from "@invisible-assistant/overlay-core/call-recap";
import type { CallRecapRunOutcome } from "@invisible-assistant/overlay-core/call-recap-run";
import type { FreeSessionsRefusal } from "./free-sessions";

export type {
  CallRecapEngine,
  CallRecapFile,
  CallRecapRunOutcome,
  CallRecapState,
  CallRecapStatus,
  RecapActionItem,
  RecapBody,
  RecapChecklistEntry,
  RecapChecklistStatus,
  RecapDecision,
  RecapOpenItem,
  RecapOwner,
  RecapQuestion,
  UnstructuredRecapBody,
};

/** What `callRecap.get` answers: the state as main sees it now, and the asked-for version. */
export interface CallRecapView {
  /**
   * `generating` only while this process is running or has queued the
   * recap; a `generating` mark a crash left reads as `pending`.
   */
  state: CallRecapState;
  /** The asked-for version, or the latest; `null` when none is on disk. */
  recap: CallRecapFile | null;
  /** Every version on disk, ascending. */
  versions: number[];
}

export interface CallRecapRegenerateResult {
  /** `false` when a recap for this call is already queued or running (single flight), or refused. */
  started: boolean;
  /** Set when the free-sessions policy refused the manual run. */
  refused?: FreeSessionsRefusal;
}

export interface CallRecapEnsureResult {
  /** The calls queued now, in run order. */
  queued: string[];
}

export interface CallRecapFinishedPayload {
  sessionId: string;
  outcome: CallRecapRunOutcome;
}

export function isUnstructuredRecapBody(
  body: CallRecapFile["body"],
): body is UnstructuredRecapBody {
  return typeof (body as UnstructuredRecapBody).unstructured === "string";
}

/** `segmentKeys[id - 1]`, or `null` for an id that resolves to nothing. */
export function evidenceSegmentKey(
  recap: Pick<CallRecapFile, "segmentKeys">,
  id: number,
): string | null {
  if (!Number.isInteger(id) || id < 1) return null;
  return recap.segmentKeys[id - 1] ?? null;
}

/** The epoch-ms onset a `speechSegmentKey` or a marker key carries; `null` when it is not one. */
export function onsetOfKey(key: string): number | null {
  const head = key.split(":")[0] ?? "";
  if (!/^\d+$/.test(head)) return null;
  return Number(head);
}
