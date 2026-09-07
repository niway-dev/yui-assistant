import { useEffect, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { CaptureDisplayOption } from "@shared/types";

/**
 * Which screen this session is capturing, by name (spec "Widget — expanded").
 *
 * Only a real match on the session's own `captureDisplayId` produces a
 * display's name. Everything else — no display chosen for this session, a
 * chosen display that is no longer connected, or the list still in flight —
 * reads `widget.primaryDisplay`, the generic label, rather than naming a
 * screen this hook cannot confirm capture is actually pointed at. (Main's
 * own fallback in that case is the first source `desktopCapturer` lists,
 * which is not something the renderer can name — see `matchScreenSource` in
 * `src/main/capture/display-sources.ts`.)
 */
export function useDisplayLabel(captureDisplayId: string | null): string {
  const t = useTranslations();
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

  const match = displays.find((display) => display.id === captureDisplayId);
  return match?.label ?? t("widget.primaryDisplay");
}
