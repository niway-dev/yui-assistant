import { useProfileSummary } from "@renderer/features/widget/use-profile-summary";

export interface RailChecklist {
  done: number;
  total: number;
}

/**
 * The checklist progress the rail shows ("3/12", "Empty"). The one place the
 * rail learns it, so swapping the source is a change to this hook and nothing
 * else.
 *
 * It is the profile's own checklist for now — `done` is always 0, because
 * nothing yet marks an item done. A per-session checklist
 * (`useSessionChecklist`, being built on its own branch) replaces the body of
 * this hook when it lands; the rail takes the `{ done, total }` shape and does
 * not care where it came from. `null` while the profile has not answered.
 */
export function useRailChecklist(profileSlug: string | null): RailChecklist | null {
  return useProfileSummary(profileSlug)?.checklist ?? null;
}
