/**
 * A moment in the session as a clock reading, in the machine's own zone.
 *
 * Deliberately not the app's `TIME_ZONE` (UTC, what `useFormatter` would
 * apply): a person reading the thread during the call compares its times to
 * the clock on their own screen, and a UTC reading is wrong everywhere but one
 * zone. The locale still comes from the app, so the 12/24-hour form follows
 * the language the rest of the panel is in.
 *
 * One helper for every clock reading in the thread — the "session started"
 * divider and each bubble's time — so they cannot drift apart in form.
 */
export function formatClockTime(locale: string, at: number): string {
  return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(
    new Date(at),
  );
}
