import { useCallback, useEffect, useRef, useState } from "react";
import type { PermissionKind, PermissionState } from "@shared/types";

export type PermissionStatuses = Partial<Record<PermissionKind, PermissionState>>;

/**
 * The real OS status of the two permissions the wizard asks for, never an
 * assumption. Re-checked on window focus because the grant happens in System
 * Settings, outside this window, and macOS/Electron expose no "permission
 * changed" event (Phase 4 entry: https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-4--permissions-capture-and-honest-status). The wizard owns this hook (not
 * the readiness list) so the rail and the footer note read the same answer
 * the Get ready stage shows.
 *
 * Accessibility is deliberately not asked for: the app's shortcuts are
 * Electron `globalShortcut`s, which need no macOS Accessibility grant, and
 * `PermissionKind` has no such entry.
 */
export function usePermissionStatuses(): {
  statuses: PermissionStatuses;
  requesting: PermissionKind | null;
  request: (kind: PermissionKind) => Promise<void>;
  /**
   * `true` once Screen & System Audio Recording was seen turning from not
   * granted to granted while the wizard was open: macOS applies it on the next
   * launch. A grant that was already there never sets it.
   */
  screenRelaunchOwed: boolean;
} {
  const [statuses, setStatuses] = useState<PermissionStatuses>({});
  const [requesting, setRequesting] = useState<PermissionKind | null>(null);
  const [screenRelaunchOwed, setScreenRelaunchOwed] = useState(false);
  const lastScreen = useRef<PermissionState | undefined>(undefined);

  const noteScreen = useCallback((screen: PermissionState): void => {
    if (
      screen === "granted" &&
      lastScreen.current !== undefined &&
      lastScreen.current !== "granted"
    ) {
      setScreenRelaunchOwed(true);
    }
    lastScreen.current = screen;
  }, []);

  useEffect(() => {
    let cancelled = false;
    const refresh = (): void => {
      void window.api.permissions.check().then((status) => {
        if (cancelled) return;
        noteScreen(status.screen);
        setStatuses({ microphone: status.microphone, screen: status.screen });
      });
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", refresh);
    };
  }, [noteScreen]);

  const request = useCallback(
    async (kind: PermissionKind): Promise<void> => {
      setRequesting(kind);
      try {
        const status = await window.api.permissions.request(kind);
        if (kind === "screen") noteScreen(status.screen);
        setStatuses((prev) => ({ ...prev, [kind]: status[kind] }));
      } finally {
        setRequesting(null);
      }
    },
    [noteScreen],
  );

  return { statuses, requesting, request, screenRelaunchOwed };
}

/** Both permissions the product needs are granted — part of "All set for a call". */
export function requiredPermissionsGranted(statuses: PermissionStatuses): boolean {
  return statuses.microphone === "granted" && statuses.screen === "granted";
}
