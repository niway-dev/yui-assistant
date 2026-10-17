import { useCallback, useEffect, useRef, useState } from "react";
import type { ProfileOperationResult } from "@shared/types";

/**
 * One autosave region — `profile.md`'s visible fields as a single document,
 * the checklist, or one note — each carrying its own
 * "Saving… / Saved HH:MM / Save failed" state, per D30. Every region this
 * hook drives goes through the same shape: a debounced write, a revision
 * carried alongside the value, and a save that returns a
 * {@link ProfileOperationResult} instead of throwing, so a revision conflict
 * (D30: "manual edits do not lose to autosave") is a *state*, not an
 * exception the caller has to remember to catch.
 *
 * `update()` replaces the draft's edited fields and (re)starts a single
 * debounce timer — calling it twice within `debounceMs` collapses into one
 * save, never two racing writes. This is also *how* `profile.md`'s four
 * visible fields (name/model/confidential/instructions) serialize as one
 * document write rather than four independent ones: the editor keeps them
 * all in one `draft` object and calls `update()` with a partial patch, so
 * every edit — to any of the four fields — extends the same debounce and
 * produces the same single `save(draft)` call (D30: "an old debounce can
 * erase a newer field" is exactly what a *shared* debounce over the whole
 * document prevents).
 *
 * On a `revision-conflict` result, the region freezes: further `update()`
 * calls are ignored and no more saves are attempted until
 * `reloadFromDisk()` is called. This is the direct implementation of "the
 * editor keeps the user's unsaved draft and offers reload/copy rather than
 * silently overwriting the external edit" — freezing, not retrying with the
 * same stale revision, is what makes "silently overwriting" structurally
 * impossible rather than merely unlikely.
 */

/** `idle` is untouched since load; `dirty` is an edit waiting out the debounce. */
export type AutosaveState = "idle" | "dirty" | "saving" | "saved" | "error" | "conflict";

export interface AutosaveRegion<T> {
  draft: T;
  /**
   * Merges `patch` into the draft and (re)schedules a debounced save. No-op while `state === "conflict"`.
   * `immediate` saves on the next tick instead of after the debounce — for a discrete action (remove,
   * reorder) that has no blur to flush it. It cannot use `flush()`, which would read the draft before
   * this update has rendered.
   */
  update: (patch: Partial<T>, options?: { immediate?: boolean }) => void;
  state: AutosaveState;
  lastSavedAt: number | null;
  errorMessage: string | null;
  /** The on-disk value a revision conflict returned — populated only while `state === "conflict"`. */
  conflictCurrent: T | null;
  /** Discards the local draft, adopts `conflictCurrent` as the new draft/revision, and un-freezes the region. */
  reloadFromDisk: () => void;
  /** Saves immediately, bypassing the debounce — used on blur/unmount so a very recent edit is never silently lost. */
  flush: () => Promise<void>;
}

export interface UseAutosaveRegionParams<T> {
  initialValue: T;
  save: (value: T) => Promise<ProfileOperationResult<T>>;
  debounceMs?: number;
}

const DEFAULT_DEBOUNCE_MS = 800;

export function useAutosaveRegion<T>(params: UseAutosaveRegionParams<T>): AutosaveRegion<T> {
  const { save, debounceMs = DEFAULT_DEBOUNCE_MS } = params;

  const [draft, setDraft] = useState<T>(params.initialValue);
  const [state, setState] = useState<AutosaveState>("idle");
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [conflictCurrent, setConflictCurrent] = useState<T | null>(null);

  const draftRef = useRef(draft);
  draftRef.current = draft;
  const frozenRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveRef = useRef(save);
  saveRef.current = save;

  const performSave = useCallback(async () => {
    if (frozenRef.current) return;
    setState("saving");
    try {
      const result = await saveRef.current(draftRef.current);
      if (result.ok) {
        setDraft(result.value);
        setState("saved");
        setLastSavedAt(Date.now());
        setErrorMessage(null);
      } else if (result.error.kind === "revision-conflict") {
        frozenRef.current = true;
        setConflictCurrent(result.current ?? null);
        setState("conflict");
      } else {
        setErrorMessage(result.error.message);
        setState("error");
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : String(error));
      setState("error");
    }
  }, []);

  const clearTimer = (): void => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const update = useCallback(
    (patch: Partial<T>, options?: { immediate?: boolean }) => {
      if (frozenRef.current) return;
      setDraft((current) => ({ ...current, ...patch }));
      setState("dirty");
      clearTimer();
      timerRef.current = setTimeout(() => void performSave(), options?.immediate ? 0 : debounceMs);
    },
    [debounceMs, performSave],
  );

  const flush = useCallback(async () => {
    clearTimer();
    await performSave();
  }, [performSave]);

  useEffect(() => clearTimer, []);

  const reloadFromDisk = useCallback(() => {
    setConflictCurrent((current) => {
      if (current === null) return current;
      frozenRef.current = false;
      setDraft(current);
      setState("saved");
      setLastSavedAt(Date.now());
      return null;
    });
  }, []);

  return {
    draft,
    update,
    state,
    lastSavedAt,
    errorMessage,
    conflictCurrent,
    reloadFromDisk,
    flush,
  };
}
