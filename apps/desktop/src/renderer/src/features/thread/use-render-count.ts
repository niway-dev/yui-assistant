import { useRef } from "react";

/**
 * A real, inspectable render counter — incremented in a ref (so reading it
 * never itself triggers a re-render), surfaced by each leaf bubble as
 * `data-render-count`. This is the actual, testable evidence behind "the
 * thread stays readable through a long meeting" (`docs/execution-plan.md`
 * Phase 7's exit criterion): a finished row wrapped in `React.memo` with a
 * by-value comparator (see `speech-bubble.tsx` and its siblings) should stop
 * incrementing once no field of its own row has changed, even though
 * `projectThread` allocates a fresh row array — and fresh row objects — on
 * every new event. `thread-view.performance.test.tsx` asserts this directly
 * by reading the attribute after appending further, unrelated events.
 */
export function useRenderCount(): number {
  const ref = useRef(0);
  ref.current += 1;
  return ref.current;
}
