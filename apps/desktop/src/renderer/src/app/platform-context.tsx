import { createContext, useContext, type ReactNode } from "react";
import type { Platform } from "@shared/types";

const PlatformContext = createContext<Platform | null>(null);

/**
 * The desktop platform the app is running on, read once over
 * `DesktopApi.app.getPlatform()` in `main.tsx`'s `bootstrap()` and seeded
 * here before the first paint — same shape as `SettingsProvider` and
 * `ShortcutsProvider` for the same reason: a component that renders a
 * platform-specific label (e.g. `formatAccelerator`) must never show the
 * wrong platform's alphabet for even one frame while a fetch is in flight.
 *
 * No setter, and no `onChanged` subscription unlike `SettingsProvider` or
 * `ClickThroughProvider`: the platform the app is running on cannot change
 * while it runs, so there is nothing here to keep mirrored after the seed.
 */
export function PlatformProvider({
  initialPlatform,
  children,
}: {
  initialPlatform: Platform;
  children: ReactNode;
}) {
  return <PlatformContext.Provider value={initialPlatform}>{children}</PlatformContext.Provider>;
}

export function usePlatform(): Platform {
  const ctx = useContext(PlatformContext);
  if (ctx === null) {
    throw new Error("usePlatform must be used within <PlatformProvider>");
  }
  return ctx;
}
