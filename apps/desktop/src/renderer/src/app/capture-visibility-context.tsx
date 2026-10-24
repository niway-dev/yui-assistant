import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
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

/**
 * While hidden, cancels every drag the page starts. Selected text in an input
 * or textarea can be dragged out, and the OS draws that drag's ghost image and
 * cursor outside the window's content protection, so a share would capture
 * them (issue #279). Selecting, typing and copying never start a `dragstart`,
 * so they keep working. Reads the `<html>` attribute at event time, so it
 * follows every status change without being re-installed. Returns the remover.
 */
export function blockDragWhileCaptureHidden(doc: Document = document): () => void {
  const onDragStart = (event: DragEvent): void => {
    if (doc.documentElement.hasAttribute("data-capture-hidden")) event.preventDefault();
  };
  doc.addEventListener("dragstart", onDragStart, true);
  return () => doc.removeEventListener("dragstart", onDragStart, true);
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

  // Every status from main goes through here: the `<html>` attribute is set
  // the moment the status arrives, before React renders or paints, because a
  // passive effect would run after a paint and the cursor over a window that
  // just became hidden must not be non-default for even one frame (issue #279).
  const commitStatus = (next: CaptureVisibilityStatus): void => {
    applyCaptureHiddenAttribute(next.visible);
    setStatus(next);
  };

  useEffect(
    () =>
      window.api.overlay.onCaptureVisibilityChanged((next) => {
        applyCaptureHiddenAttribute(next.visible);
        setStatus(next);
      }),
    [],
  );

  // Safety net, before paint: `main.tsx` sets the attribute for the initial
  // status, and `commitStatus` / the listener for every later one; this keeps
  // the attribute equal to the rendered status if a path ever misses it.
  useLayoutEffect(() => applyCaptureHiddenAttribute(status.visible), [status.visible]);

  const setCaptureVisible = async (visible: boolean): Promise<void> => {
    commitStatus(await window.api.overlay.setCaptureVisible(visible));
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
