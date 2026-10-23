import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { CaptureVisibilityStatus } from "@shared/types";

interface CaptureVisibilityContextValue {
  /**
   * True while others can see the app in a screen share or recording — the
   * status main derived from the protection it actually applied
   * (`docs/adr/0066-visible-in-screen-share-is-a-product-mode.md`).
   */
  captureVisible: boolean;
  /** False when this build or platform cannot hide the app at all: then `captureVisible` is always true. */
  canHide: boolean;
  setCaptureVisible: (visible: boolean) => Promise<void>;
}

/**
 * Marks `<html>` while the app is hidden from screen share, so `base.css` can
 * force the OS default cursor in every window and every portal
 * (`html[data-capture-hidden]`, issue #279). It lives on the document root, not
 * on a shell, because `ui/select.tsx` portals its listbox into `document.body`.
 * Idempotent: setting or removing it twice changes nothing.
 */
export function applyCaptureHiddenAttribute(
  visible: boolean,
  root: HTMLElement = document.documentElement,
): void {
  if (visible) delete root.dataset.captureHidden;
  else root.dataset.captureHidden = "";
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

  // `main.tsx` already set the attribute from the initial status before the
  // first paint; this keeps it following every later change from main.
  useEffect(() => applyCaptureHiddenAttribute(status.visible), [status.visible]);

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
