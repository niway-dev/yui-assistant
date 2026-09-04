import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";

/**
 * The live session thread (`docs/execution-plan.md` Phase 7). Unlike
 * `profiles.ts`, this file does *not* define its own DTO shapes distinct
 * from the pure package's — `SessionEvent` (`packages/overlay-core/src/session-context.ts`)
 * is already exactly what crosses the IPC boundary: plain, JSON-serializable
 * data with no revision/conflict concerns (profiles.ts's DTO layer exists
 * specifically for those). Re-exported here so both main and renderer import
 * a single name from `@shared/types`, matching every other cross-boundary
 * type in this app.
 */
export type { SessionEvent };

/**
 * What a shortcut-driven thread-navigation action means to the renderer
 * (`src/renderer/src/features/thread/live-thread-panel.tsx`). The main
 * process only ever broadcasts one of these tokens — it has no DOM to
 * scroll or bubble to focus itself; see `src/main/index.ts`'s
 * `shortcutHandlers`.
 */
export const THREAD_NAVIGATE_ACTIONS = [
  "previous-answer",
  "next-answer",
  "scroll-up",
  "scroll-down",
] as const;
export type ThreadNavigateAction = (typeof THREAD_NAVIGATE_ACTIONS)[number];
