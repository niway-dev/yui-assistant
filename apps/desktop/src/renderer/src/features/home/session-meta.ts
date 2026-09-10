/**
 * The one line under a resumable session's title: `3 Sep · 42 min`. Both
 * halves are values, so the caller sets them in mono; this module only
 * decides what they say.
 */

/** Day and short month in the UI's locale — the year is implied, these are recent. */
export function formatSessionDate(locale: string, at: number): string {
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(new Date(at));
}

/** Whole minutes between two instants, never negative — a clock that went backwards reads as 0, not as a bug on screen. */
export function sessionMinutes(startedAt: number, endedAt: number): number {
  return Math.max(0, Math.round((endedAt - startedAt) / 60_000));
}
