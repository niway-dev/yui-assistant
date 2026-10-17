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
