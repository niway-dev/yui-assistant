import { useEffect } from "react";

/**
 * Marks the document dark, unconditionally.
 *
 * The app ships dark only (`theme.css`, doc §1): a translucent light surface
 * is unreadable over a video call, which is the one case the overlay exists
 * for. `theme.css` therefore declares a single palette on `:root`, and no
 * stylesheet in this app has a light branch to switch to.
 *
 * This effect used to mirror `prefers-color-scheme` onto the `.dark` class.
 * That branch is gone, but the class is still set: it is what `color-scheme`
 * keys off, so the native form controls, the caret and the default scrollbars
 * come up dark instead of light-on-dark. The stored theme preference is still
 * honoured by the main process for the OS-level chrome (`settings.ipc.ts`);
 * it simply has nothing left to change in here.
 */
export function ThemeEffect() {
  useEffect(() => {
    document.documentElement.classList.add("dark");
    document.documentElement.style.colorScheme = "dark";
  }, []);

  return null;
}
