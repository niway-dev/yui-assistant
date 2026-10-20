import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { CaptureVisibilityStatus } from "@shared/types";

interface CaptureVisibilityContextValue {
  /**
   * True while others can see the app in a screen share or recording — the
   * status main derived from the protection it actually applied
   * (`docs/adr/0063-visible-in-screen-share-is-a-product-mode.md`).
   */
  captureVisible: boolean;
  /** False when this build or platform cannot hide the app at all: then `captureVisible` is always true. */
  canHide: boolean;
  setCaptureVisible: (visible: boolean) => Promise<void>;
}

const CaptureVisibilityContext = createContext<CaptureVisibilityContextValue | null>(null);

/**
 * Mirrors the main process's "Visible in screen share" status.
 *
 * Takes `initialStatus` rather than defaulting to hidden and fetching
 * afterwards — same reasoning as `SettingsProvider.initialSettings`
 * (`main.tsx` reads it before the first paint): the indicator is the app's
 * only signal of whether a share can see it, and it must never render
 * "hidden" for even one frame while the real window is, in fact, visible in
 * captures. A recording could start in that exact frame.
 *
 * The state only ever comes from main — the initial read, the broadcast, and
 * the answer to `setCaptureVisible` — never from the value just requested,
 * so it cannot drift from what the windows do.
 */
export function CaptureVisibilityProvider({
  initialStatus,
  children,
}: {
  initialStatus: CaptureVisibilityStatus;
  children: ReactNode;
}) {
  const [status, setStatus] = useState(initialStatus);

  useEffect(() => window.api.overlay.onCaptureVisibilityChanged(setStatus), []);

  const setCaptureVisible = async (visible: boolean): Promise<void> => {
    setStatus(await window.api.overlay.setCaptureVisible(visible));
  };

  return (
    <CaptureVisibilityContext.Provider
      value={{ captureVisible: status.visible, canHide: status.canHide, setCaptureVisible }}
    >
      {children}
    </CaptureVisibilityContext.Provider>
  );
}

export function useCaptureVisibility(): CaptureVisibilityContextValue {
  const ctx = useContext(CaptureVisibilityContext);
  if (!ctx) {
    throw new Error("useCaptureVisibility must be used within <CaptureVisibilityProvider>");
  }
  return ctx;
}
