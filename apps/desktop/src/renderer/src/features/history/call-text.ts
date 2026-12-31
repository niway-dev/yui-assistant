import { useLocale, useTranslations } from "@invisible-assistant/i18n";
import {
  QUICK_CALL_SLUG,
  callDurationMs,
  type ProfileSummaryDto,
  type SessionSummary,
  sessionKindOf,
} from "@shared/types";
import { formatSessionDate, sessionMinutes } from "@renderer/features/home/session-meta";

/**
 * The two lines every call row shows: when it happened ("3 Sep · 10:00") and
 * how long and under which profile ("42 min · Sales"). A call has no title of
 * its own yet, and a number would read as "call N of a story" that a thread
 * does not promise.
 */
export function useCallText(
  profiles: readonly ProfileSummaryDto[],
): (call: SessionSummary) => { label: string; meta: string; profile: string; solo: boolean } {
  const t = useTranslations();
  const locale = useLocale();
  const names = new Map(profiles.map((profile) => [profile.slug, profile.name]));
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" });

  return (call) => {
    const profile =
      call.profileSlug === QUICK_CALL_SLUG
        ? t("history.quickCall")
        : (names.get(call.profileSlug) ?? call.profileSlug);
    const duration =
      call.endedAt === null
        ? t("history.callOngoing")
        : // A resumed call (ADR-0083) lasted its parts, not the hours between them.
          t("history.callMinutes", { minutes: sessionMinutes(0, callDurationMs(call)) });
    return {
      label: t("history.callLabel", {
        date: formatSessionDate(locale, call.startedAt),
        time: time.format(new Date(call.startedAt)),
      }),
      meta: t("history.callMeta", { duration, profile }),
      profile,
      // A call written before the kind existed has none: it reads as a call (ADR-0088).
      solo: sessionKindOf(call.settings) === "solo",
    };
  };
}
