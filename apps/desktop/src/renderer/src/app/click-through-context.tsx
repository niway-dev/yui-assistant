import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

interface ClickThroughContextValue {
  /** True while mouse clicks pass through the overlay to whatever sits behind it. */
  clickThroughEnabled: boolean;
  setClickThroughEnabled: (enabled: boolean) => Promise<void>;
}

const ClickThroughContext = createContext<ClickThroughContextValue | null>(null);

/**
 * Mirrors the main process's click-through state — same shape as
 * `CaptureVisibilityProvider` for the same reason: `initialClickThrough` is
 * fetched in `main.tsx` before the first paint rather than defaulting to
 * `false`, so the "clicks pass through right now" indicator can never render
 * the wrong state for even one frame.
 *
 * Deliberately a separate provider/context from `CaptureVisibilityProvider`,
 * not folded into it: click-through and capture-visibility are two
 * independent booleans that mean two different things (one is about mouse
 * input, the other about what a screen capture sees) and can be on
 * simultaneously — conflating them into one context would make that harder
 * to keep straight, not easier.
 */
export function ClickThroughProvider({
  initialClickThrough,
  children,
}: {
  initialClickThrough: boolean;
  children: ReactNode;
}) {
  const [clickThroughEnabled, setClickThroughState] = useState(initialClickThrough);

  useEffect(() => window.api.overlay.onClickThroughChanged(setClickThroughState), []);

  const setClickThroughEnabled = async (enabled: boolean): Promise<void> => {
    setClickThroughState(await window.api.overlay.setClickThrough(enabled));
  };

  return (
    <ClickThroughContext.Provider value={{ clickThroughEnabled, setClickThroughEnabled }}>
      {children}
    </ClickThroughContext.Provider>
  );
}

export function useClickThrough(): ClickThroughContextValue {
  const ctx = useContext(ClickThroughContext);
  if (!ctx) {
    throw new Error("useClickThrough must be used within <ClickThroughProvider>");
  }
  return ctx;
}
