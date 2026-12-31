import { useSyncExternalStore } from "react";
import type { FreeSessionsRefusal } from "@shared/types";

/**
 * Which refusal gate the current window is showing, if any. Each window has
 * its own renderer process, so a refusal in the panel opens the gate over the
 * panel, and one in History opens it over the base app.
 */
let openCode: FreeSessionsRefusal | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function openFreeSessionsGate(code: FreeSessionsRefusal): void {
  if (openCode === code) return;
  openCode = code;
  emit();
}

export function closeFreeSessionsGate(): void {
  if (openCode === null) return;
  openCode = null;
  emit();
}

/**
 * Routes a refusal from a live action: `sign-in-required` opens the gate,
 * `trial-exhausted` is shown inline by the caller with its plans link.
 * Returns the inline code when the caller must render it.
 */
export function handleFreeSessionsRefusal(code: FreeSessionsRefusal): FreeSessionsRefusal | null {
  if (code === "sign-in-required") {
    openFreeSessionsGate(code);
    return null;
  }
  return code;
}

/** Test-only: forgets any open gate between tests. */
export function resetFreeSessionsGateForTests(): void {
  openCode = null;
  emit();
}

export function useFreeSessionsGate(): FreeSessionsRefusal | null {
  return useSyncExternalStore(
    subscribe,
    () => openCode,
    () => null,
  );
}
