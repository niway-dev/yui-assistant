import { useLayoutEffect, useState } from "react";
import { continueRender, delayRender, cancelRender, useCurrentFrame } from "remotion";
import { FPS } from "../theme";

const FACES = [
  '400 14px "Geist Variable"',
  '600 14px "Geist Variable"',
  '400 14px "Geist Mono Variable"',
];

let fonts: Promise<void> | null = null;

function loadFonts(): Promise<void> {
  fonts ??= Promise.all(FACES.map((face) => document.fonts.load(face))).then((loaded) => {
    if (loaded.some((faces) => faces.length === 0)) {
      throw new Error("A Geist face did not load: check the @fontsource imports in theme.css.");
    }
  });
  return fonts;
}

const macrotask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * The desktop's CSS animations run on the wall clock, so two renders of one
 * frame would differ. A looping one is moved to the frame's own time; one that
 * plays once is taken to its end, because when it started is not known here.
 */
function pinAnimations(frame: number): void {
  for (const animation of document.getAnimations()) {
    const timing = animation.effect?.getComputedTiming();
    if (!timing) continue;
    animation.pause();
    animation.currentTime =
      timing.iterations === Infinity ? (frame / FPS) * 1000 : Number(timing.endTime ?? 0);
  }
}

/**
 * The thread follows its last line when a row changes, but the panel's footer
 * can change height after that, which leaves the thread short of the end by an
 * amount that depends on what this tab drew before. Both observers report
 * before the next paint, so the thread is never drawn anywhere but at its end.
 */
function pinThreads(): void {
  for (const thread of document.querySelectorAll('[data-testid="thread-view"]')) {
    threadResizes.observe(thread);
    thread.scrollTop = thread.scrollHeight;
  }
}

const threadResizes = new ResizeObserver(pinThreads);
new MutationObserver(pinThreads).observe(document.documentElement, {
  subtree: true,
  childList: true,
  characterData: true,
});

/**
 * Resolves when what is on the page has been painted. Without it a screenshot
 * can catch the page half repainted. A tab that is not painting never calls
 * back, so the wait has an end.
 */
const painted = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 250);
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0)));
  });

/** Resolves once the page has gone a few turns of the event loop without changing. */
async function quiet(isOpen: () => boolean): Promise<void> {
  let changed = false;
  const watcher = new MutationObserver(() => {
    changed = true;
  });
  watcher.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
  });
  for (let still = 0; still < 4 && isOpen(); still += 1) {
    await macrotask();
    if (changed) still = 0;
    changed = false;
  }
  watcher.disconnect();
}

/**
 * Holds every frame until the desktop components are done reacting to it: they
 * read `window.api` through promises and set state in effects, so the first
 * paint after a change is not the final one.
 *
 * Returns false until the fonts are loaded, and nothing may be drawn before
 * that: the thread measures itself as it mounts. The hold covers both waits,
 * because a tab's first frame has nothing mounted to settle until they load.
 */
export function useSettledFrame(): boolean {
  const frame = useCurrentFrame();
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const handle = delayRender(`Settling frame ${frame}`);
    let open = true;
    const release = (): void => {
      if (!open) return;
      open = false;
      continueRender(handle);
    };
    void (async () => {
      if (!ready) {
        await loadFonts();
        // Drawing starts here; the effect that follows takes over the hold.
        if (open) setReady(true);
        return;
      }
      await quiet(() => open);
      if (!open) return;
      pinAnimations(frame);
      pinThreads();
      await painted();
      release();
    })().catch((error: unknown) => cancelRender(error));
    return release;
  }, [frame, ready]);
  return ready;
}
