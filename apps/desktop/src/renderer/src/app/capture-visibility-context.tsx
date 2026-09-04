import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

interface CaptureVisibilityContextValue {
  /** True while the debug/demo override has suspended content protection — see `docs/adr/0008-debug-capture-visibility-toggle.md`. */
  captureVisible: boolean;
  setCaptureVisible: (visible: boolean) => Promise<void>;
}

const CaptureVisibilityContext = createContext<CaptureVisibilityContextValue | null>(null);

/**
 * Mirrors the main process's debug capture-visibility override.
 *
 * Takes `initialCaptureVisible` rather than defaulting to `false` and
 * fetching afterwards — same reasoning as `SettingsProvider.initialSettings`
 * (`main.tsx` reads it before the first paint): a banner that is the app's
 * only signal "you are currently exposed" must never render "protected" for
 * even one frame while the real window is, in fact, visible in captures. A
 * demo recording could start in that exact frame.
 */
export function CaptureVisibilityProvider({
  initialCaptureVisible,
  children,
}: {
  initialCaptureVisible: boolean;
  children: ReactNode;
}) {
  const [captureVisible, setCaptureVisibleState] = useState(initialCaptureVisible);

  useEffect(() => window.api.overlay.onCaptureVisibleChanged(setCaptureVisibleState), []);

  const setCaptureVisible = async (visible: boolean): Promise<void> => {
    setCaptureVisibleState(await window.api.overlay.setCaptureVisible(visible));
  };

  return (
    <CaptureVisibilityContext.Provider value={{ captureVisible, setCaptureVisible }}>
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
