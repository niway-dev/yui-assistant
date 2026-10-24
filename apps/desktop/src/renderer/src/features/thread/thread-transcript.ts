import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { projectThread, type ThreadRow } from "@invisible-assistant/overlay-core/thread-view";
import { formatClockTime } from "./format-clock-time";

/** The human labels a transcript needs, resolved by the caller from i18n. */
export interface TranscriptLabels {
  me: string;
  them: string;
  assistant: string;
  /** The question line of an ask with no text of its own (`row.question === null`). */
  aboutTheCall: string;
  screenshot: string;
  recap: string;
  /** The line a resumed call's next part begins with (ADR-0083), already formatted ("Part 2 · resumed 13:40"). Absent: the row is left out. */
  part?: (index: number, t: number) => string;
}

/**
 * A call's thread as plain text, one block per row, ready for the clipboard.
 *
 * Built from the same `projectThread` rows History and the live panel render,
 * so what is copied is what was on screen — speech turns merged the same way,
 * in the same order. Rows that carry no words of their own (gaps, checklist
 * notices, screenshots) become one short marker line, so the text reads as
 * notes and not as a dump of the event log.
 */
export function threadToText(
  events: readonly SessionEvent[],
  locale: string,
  labels: TranscriptLabels,
): string {
  return projectThread(events)
    .map((row) => rowToText(row, locale, labels))
    .filter((block): block is string => block !== null)
    .join("\n\n");
}

function rowToText(row: ThreadRow, locale: string, labels: TranscriptLabels): string | null {
  switch (row.kind) {
    case "speech":
      return `[${formatClockTime(locale, row.startedAt)}] ${row.speaker === "me" ? labels.me : labels.them}: ${row.text}`;
    case "ask": {
      const question = row.question ?? labels.aboutTheCall;
      const lines = [`[${formatClockTime(locale, row.t)}] ${labels.me}: ${question}`];
      if (row.answer.length > 0) lines.push(`${labels.assistant}: ${row.answer}`);
      if (row.explanation) lines.push(row.explanation.text);
      return lines.join("\n");
    }
    case "recap":
      return `[${formatClockTime(locale, row.t)}] ${labels.recap}: ${row.text}`;
    case "screen":
      return `[${formatClockTime(locale, row.t)}] ${labels.screenshot}${row.caption ? `: ${row.caption}` : ""}`;
    case "part":
      return labels.part ? `— ${labels.part(row.index, row.t)} —` : null;
    case "checklist":
    case "gap":
      return null;
    default: {
      const exhaustive: never = row;
      throw new Error(`thread-transcript.ts: unhandled row kind: ${JSON.stringify(exhaustive)}`);
    }
  }
}
