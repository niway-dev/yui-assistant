/**
 * The human-readable face of a session (D26): a pure function from the
 * event log to Markdown, always derived, never the reverse. No code path in
 * this codebase writes `transcript.md` and then reads *from* it as a source
 * of truth for anything — `session-store.ts`'s `closeSession`/
 * `regenerateTranscript` are the only writers, and both call this function
 * fresh every time rather than patching a prior version. Regenerating it is
 * always correct because it is always regenerated, exactly the same
 * discipline `thread-view.ts`'s `projectThread` already uses for the live
 * UI projection — this module is that same idea's Markdown-shaped sibling.
 */

import {
  isAskEvent,
  isChecklistEvent,
  isExplanationEvent,
  isScreenEvent,
  isSpeechEvent,
  type SessionEvent,
} from "./session-context";

export interface TranscriptSessionInfo {
  sessionId: string;
  profileSlug: string;
  startedAt: number;
  endedAt: number | null;
}

function formatTimestamp(t: number): string {
  return new Date(t).toISOString();
}

/**
 * Renders every event kind (not just speech — `digest.ts`'s own transcript
 * for the model prompt is speech-only and deliberately separate; this is the
 * full, human-facing record). Events are sorted by `t` defensively, matching
 * `projectThread`'s own "the writer always appends in order, but a
 * projection should not assume it" discipline.
 */
export function renderTranscriptMarkdown(
  session: TranscriptSessionInfo,
  events: readonly SessionEvent[],
): string {
  const sorted = [...events].sort((a, b) => a.t - b.t);

  const lines: string[] = [
    `# Session ${session.sessionId}`,
    "",
    `Profile: ${session.profileSlug}`,
    `Started: ${formatTimestamp(session.startedAt)}`,
    `Ended: ${session.endedAt !== null ? formatTimestamp(session.endedAt) : "(in progress)"}`,
    "",
  ];

  if (sorted.length === 0) {
    lines.push("_Nothing was captured in this session._");
    return `${lines.join("\n")}\n`;
  }

  for (const event of sorted) {
    if (isSpeechEvent(event)) {
      const who = event.speaker === "me" ? "Me" : "Them";
      const echoTag = event.echo ? " (echo, excluded from what the assistant reads)" : "";
      lines.push(`**${who}${echoTag}** _(${formatTimestamp(event.t)})_: ${event.text}`);
    } else if (isScreenEvent(event)) {
      const caption = event.caption ? ` — ${event.caption}` : "";
      lines.push(`**Screenshot** _(${formatTimestamp(event.t)})_: \`${event.imageRef}\`${caption}`);
    } else if (isAskEvent(event)) {
      // `question: null` means "asked about the call" (the `askAboutTheCall`
      // shortcut's no-text flow) — never rendered as the literal word "null",
      // and never the instruction main substituted for the provider, which
      // this pure package has no knowledge of at all.
      const questionText = event.question ?? "About the call";
      lines.push(`**Q** _(${formatTimestamp(event.t)})_: ${questionText}`);
      lines.push(`**A**: ${event.answer}`);
    } else if (isChecklistEvent(event)) {
      lines.push(
        `**Checklist** _(${formatTimestamp(event.t)})_: ${event.itemId} — ${event.status}`,
      );
    } else if (isExplanationEvent(event)) {
      lines.push(`> Explanation: ${event.text}`);
    }
    lines.push("");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}
