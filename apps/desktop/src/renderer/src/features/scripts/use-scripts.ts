import { useCallback, useEffect, useState } from "react";
import type { ScriptDto } from "@shared/types";

/**
 * Every script, most recently used first (ADR-0090), kept current through
 * `scripts:changed`: main broadcasts it after any create, edit, delete or
 * open, so the panel, the rail and the main window never disagree.
 * `undefined` until the first answer.
 */
export function useScripts(): { scripts: ScriptDto[] | undefined; refresh: () => Promise<void> } {
  const [scripts, setScripts] = useState<ScriptDto[] | undefined>(undefined);

  const refresh = useCallback(async () => {
    setScripts(await window.api.scripts.list());
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = (): void => {
      void window.api.scripts.list().then((next) => {
        if (!cancelled) setScripts(next);
      });
    };
    load();
    const unsubscribe = window.api.scripts.onChanged(load);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return { scripts, refresh };
}
