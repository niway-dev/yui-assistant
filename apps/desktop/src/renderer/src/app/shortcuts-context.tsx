import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { ShortcutAction, ShortcutSettings } from "@shared/types";

interface ShortcutsContextValue {
  shortcuts: ShortcutSettings;
  /** Per-action registration result — `false` means the binding did not take (malformed, or owned by another app). */
  status: Record<ShortcutAction, boolean>;
  /** Persists a rebinding and re-registers every shortcut; refreshes `status` from the result. */
  updateShortcut: (action: ShortcutAction, accelerator: string) => Promise<void>;
  /** Releases every global shortcut. Call before a key recorder starts listening. */
  suspend: () => Promise<void>;
  /** Re-registers every shortcut and refreshes `status`. Call after suspend, success or not. */
  resume: () => Promise<void>;
}

const ShortcutsContext = createContext<ShortcutsContextValue | null>(null);

/**
 * Mirrors the main process's persisted shortcuts and their live registration
 * status. `initialShortcuts`/`initialStatus` are fetched in `main.tsx` before
 * the first paint, same reasoning as `SettingsProvider`/`CaptureVisibilityProvider`:
 * the Shortcuts section shouldn't flash "unregistered" for every action while
 * a fetch is in flight.
 */
export function ShortcutsProvider({
  initialShortcuts,
  initialStatus,
  children,
}: {
  initialShortcuts: ShortcutSettings;
  initialStatus: Record<ShortcutAction, boolean>;
  children: ReactNode;
}) {
  const [shortcuts, setShortcuts] = useState(initialShortcuts);
  const [status, setStatus] = useState(initialStatus);

  useEffect(() => window.api.shortcuts.onChanged(setShortcuts), []);

  const updateShortcut = useCallback(async (action: ShortcutAction, accelerator: string) => {
    setShortcuts(await window.api.shortcuts.update(action, accelerator));
  }, []);

  const suspend = useCallback(async () => {
    await window.api.shortcuts.suspend();
  }, []);

  const resume = useCallback(async () => {
    await window.api.shortcuts.resume();
    setStatus(await window.api.shortcuts.getStatus());
  }, []);

  const value = useMemo(
    () => ({ shortcuts, status, updateShortcut, suspend, resume }),
    [shortcuts, status, updateShortcut, suspend, resume],
  );

  return <ShortcutsContext.Provider value={value}>{children}</ShortcutsContext.Provider>;
}

export function useShortcuts(): ShortcutsContextValue {
  const ctx = useContext(ShortcutsContext);
  if (!ctx) throw new Error("useShortcuts must be used within <ShortcutsProvider>");
  return ctx;
}
