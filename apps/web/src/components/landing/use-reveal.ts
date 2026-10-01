import { useEffect, useRef, useState } from "react";

/**
 * Scroll-reveal for a section card: returns a ref to attach to the element
 * and a `data-reveal` state ("pending" | "visible") that theme.css turns
 * into a fade/slide-up transition.
 *
 * `prefers-reduced-motion` is handled in CSS (theme.css only declares the
 * hidden starting state inside a `no-preference` media query), so this hook
 * stays unconditional — a reduced-motion viewer just never sees the
 * "pending" state styled as hidden, and this still correctly reports
 * "visible" once the element is on screen.
 *
 * Falls back to immediately "visible" when IntersectionObserver isn't
 * available (very old browsers; always available in jsdom tests, which
 * stub it — see src/vitest.setup.ts).
 */
export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [state, setState] = useState<"pending" | "visible">("pending");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setState("visible");
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setState("visible");
          observer.disconnect();
        }
      },
      { threshold: 0.2 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return { ref, state };
}
