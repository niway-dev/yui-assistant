import { useEffect, useState } from "react";
import type { CaptureDisplayOption } from "@shared/types";

/** The displays main lists, read once per mount. */
export function useDisplays(): CaptureDisplayOption[] {
  const [displays, setDisplays] = useState<CaptureDisplayOption[]>([]);
  useEffect(() => {
    let cancelled = false;
    void window.api.capture.listDisplays().then((list) => {
      if (!cancelled) setDisplays(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return displays;
}
