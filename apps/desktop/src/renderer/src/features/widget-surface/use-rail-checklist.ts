import { useSessionChecklist } from "@renderer/features/checklist/use-session-checklist";

export interface RailChecklist {
  done: number;
  total: number;
}

/**
 * The checklist progress the rail shows ("3/12", "Empty"). The one place the
 * rail learns it: this session's own checklist (`useSessionChecklist`), the
 * same list the panel's Checklist view ticks, so a tick in the panel moves
 * this count through the `checklist:changed` broadcast. `null` until main has
 * answered.
 */
export function useRailChecklist(sessionId: string | null): RailChecklist | null {
  const checklist = useSessionChecklist(sessionId);
  return checklist ? { done: checklist.done, total: checklist.total } : null;
}
