import { useCallback, useEffect, useState } from "react";
import type { PermissionKind, PermissionState } from "@shared/types";

export type PermissionStatuses = Partial<Record<PermissionKind, PermissionState>>;

/**
 * The real OS status of the two permissions the wizard asks for, never an
 * assumption. Re-checked on window focus because the grant happens in System
 * Settings, outside this window, and macOS/Electron expose no "permission
 * changed" event (`docs/progress.md`, Phase 4). The wizard owns this hook (not
 * the Permissions step) so the footer can block Continue and the Done step can
 * summarise it from the same answer.
 *
 * Accessibility is deliberately not asked for: the app's shortcuts are
 * Electron `globalShortcut`s, which need no macOS Accessibility grant, and
 * `PermissionKind` has no such entry.
 */
export function usePermissionStatuses(): {
  statuses: PermissionStatuses;
  requesting: PermissionKind | null;
  request: (kind: PermissionKind) => Promise<void>;
} {
  const [statuses, setStatuses] = useState<PermissionStatuses>({});
  const [requesting, setRequesting] = useState<PermissionKind | null>(null);

  useEffect(() => {
    let cancelled = false;
    const refresh = (): void => {
      void window.api.permissions.check().then((status) => {
        if (!cancelled) setStatuses({ microphone: status.microphone, screen: status.screen });
      });
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", refresh);
    };
  }, []);

  const request = useCallback(async (kind: PermissionKind): Promise<void> => {
    setRequesting(kind);
    try {
      const status = await window.api.permissions.request(kind);
      setStatuses((prev) => ({ ...prev, [kind]: status[kind] }));
    } finally {
      setRequesting(null);
    }
  }, []);

  return { statuses, requesting, request };
}

/** Both permissions the product needs are granted — the gate for leaving the Permissions step. */
export function requiredPermissionsGranted(statuses: PermissionStatuses): boolean {
  return statuses.microphone === "granted" && statuses.screen === "granted";
}
