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

export type AutosaveState = "idle" | "saving" | "saved" | "error" | "conflict";

export interface AutosaveRegion<T> {
  draft: T;
  /** Merges `patch` into the draft and (re)schedules a debounced save. No-op while `state === "conflict"`. */
  update: (patch: Partial<T>) => void;
  state: AutosaveState;
  /** True from an edit until the save that carries it starts: the edit exists only in memory. */
  dirty: boolean;
  lastSavedAt: number | null;
  errorMessage: string | null;
  /** The on-disk value a revision conflict returned — populated only while `state === "conflict"`. */
  conflictCurrent: T | null;
  /** Discards the local draft, adopts `conflictCurrent` as the new draft/revision, and un-freezes the region. */
  reloadFromDisk: () => void;
  /** Saves immediately, bypassing the debounce — used on blur so a very recent edit is never silently lost. */
  flush: () => Promise<void>;
}

export interface UseAutosaveRegionParams<T> {
  initialValue: T;
  save: (value: T) => Promise<ProfileOperationResult<T>>;
  debounceMs?: number;
  /**
   * How to adopt a saved value when the person kept typing while the save was
   * in flight: take what the save settled (revision) without erasing the newer
   * edits. Without it the saved value replaces the draft.
   */
  rebase?: (local: T, saved: T) => T;
}

const DEFAULT_DEBOUNCE_MS = 800;

export function useAutosaveRegion<T>(params: UseAutosaveRegionParams<T>): AutosaveRegion<T> {
  const { save, debounceMs = DEFAULT_DEBOUNCE_MS } = params;

  const [draft, setDraft] = useState<T>(params.initialValue);
  const [state, setState] = useState<AutosaveState>("idle");
  const [dirty, setDirty] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [conflictCurrent, setConflictCurrent] = useState<T | null>(null);

  // The draft lives in a ref first and in state second: update() merges here
  // synchronously, so a flush() in the same tick saves the patched draft.
  const draftRef = useRef(draft);
  const editVersionRef = useRef(0);
  const conflictRef = useRef<T | null>(null);
  const frozenRef = useRef(false);
  const mountedRef = useRef(true);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyRef = useRef(0);
  const chainRef = useRef<Promise<void>>(Promise.resolve());
  const saveRef = useRef(save);
  saveRef.current = save;
  const rebaseRef = useRef(params.rebase);
  rebaseRef.current = params.rebase;

  const run = useCallback(async () => {
    if (frozenRef.current) return;
    const live = (fn: () => void): void => {
      if (mountedRef.current) fn();
    };
    live(() => {
      setDirty(false);
      setState("saving");
    });
    const versionAtStart = editVersionRef.current;
    try {
      const result = await saveRef.current(draftRef.current);
      if (result.ok) {
        const edited = editVersionRef.current !== versionAtStart;
        const next =
          edited && rebaseRef.current
            ? rebaseRef.current(draftRef.current, result.value)
            : result.value;
        draftRef.current = next;
        live(() => {
          setDraft(next);
          setState(edited ? "idle" : "saved");
          setLastSavedAt(Date.now());
          setErrorMessage(null);
        });
      } else if (result.error.kind === "revision-conflict") {
        frozenRef.current = true;
        conflictRef.current = result.current ?? null;
        live(() => {
          setConflictCurrent(result.current ?? null);
          setState("conflict");
        });
      } else {
        const message = result.error.message;
        live(() => {
          setErrorMessage(message);
          setState("error");
        });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      live(() => {
        setErrorMessage(message);
        setState("error");
      });
    }
  }, []);

  // Saves are chained: one requested while another is in flight runs after it,
  // with the draft and revision as they are by then, never the stale ones.
  const performSave = useCallback((): Promise<void> => {
    // Idle chain: start right away, so "saving" shows in the same tick.
    // `busyRef` counts requested-but-unfinished saves, queued ones included.
    const idle = busyRef.current === 0;
    busyRef.current += 1;
    const next = (idle ? run() : chainRef.current.then(run)).finally(() => {
      busyRef.current -= 1;
    });
    chainRef.current = next;
    return next;
  }, [run]);

  const clearTimer = useCallback((): void => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const update = useCallback(
    (patch: Partial<T>) => {
      if (frozenRef.current) return;
      const next = { ...draftRef.current, ...patch };
      draftRef.current = next;
      editVersionRef.current += 1;
      setDraft(next);
      setState("idle");
      setDirty(true);
      clearTimer();
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        void performSave();
      }, debounceMs);
    },
    [clearTimer, debounceMs, performSave],
  );

  const flush = useCallback(async () => {
    clearTimer();
    await performSave();
  }, [clearTimer, performSave]);

  // Unmount (profile switch, Start a call, page change): a pending debounced
  // edit is written once, fire-and-forget, instead of being lost.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current) {
        clearTimer();
        void performSave();
      }
    };
  }, [clearTimer, performSave]);

  const reloadFromDisk = useCallback(() => {
    const current = conflictRef.current;
    if (current === null) {
      // The file is gone or unreadable: nothing to adopt, so unfreeze and let
      // the caller re-read it.
      return;
    }
    conflictRef.current = null;
    frozenRef.current = false;
    draftRef.current = current;
    setConflictCurrent(null);
    setDraft(current);
    setDirty(false);
    setState("saved");
    setLastSavedAt(Date.now());
  }, []);

  return {
    draft,
    update,
    state,
    dirty,
    lastSavedAt,
    errorMessage,
    conflictCurrent,
    reloadFromDisk,
    flush,
  };
}
