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

import { formatClock } from "./bounded-transcript";
import { formatSpeakerTextLabel, resolveSessionSpeakers, type SessionSpeakers } from "./speakers";
import {
  gapSeconds,
  isGapEvent,
  isPartEvent,
  isAskEvent,
  isChecklistEvent,
  isExplanationEvent,
  isRecapEvent,
  isScreenEvent,
  isSpeechEvent,
  type ExplanationEvent,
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
  speakers?: SessionSpeakers | null,
): string {
  const sorted = [...events].sort((a, b) => a.t - b.t);
  const resolved = resolveSessionSpeakers(sorted, speakers);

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

  // Spec §5.2: an explanation renders under its parent ask, not at its own
  // chronological position — real logs interleave speech and screen events
  // between an ask and a later explanation, so rendering in strict `t` order
  // (like every other event kind here) could put `> Explanation: …` pages
  // away from the answer it belongs to, with nothing tying the two together.
  // Explanations are pulled out of the main sweep below and attached to
  // their parent `askId` instead; only an orphan (no ask with that `askId`
  // anywhere in this log — the parent was pruned, or the id is stale) falls
  // back to its own chronological position, because dropping it silently
  // would lose a real record for a reason a reader has no way to see.
  const explanationsByParent = new Map<string, ExplanationEvent[]>();
  const orphanExplanations = new Set<ExplanationEvent>();
  for (const event of sorted) {
    if (!isExplanationEvent(event)) continue;
    const hasParent = sorted.some((e) => isAskEvent(e) && e.askId === event.parentAskId);
    if (hasParent) {
      const list = explanationsByParent.get(event.parentAskId) ?? [];
      list.push(event);
      explanationsByParent.set(event.parentAskId, list);
    } else {
      orphanExplanations.add(event);
    }
  }

  for (const event of sorted) {
    if (isSpeechEvent(event)) {
      const who = formatSpeakerTextLabel(resolved.voiceOf(event));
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
      if (event.outcome?.kind === "interrupted") {
        // Kept text that stopped short (ADR-0032): a Q/A pair, labelled so a
        // reader never takes it for a finished answer.
        lines.push(`**Q** _(${formatTimestamp(event.t)})_: ${questionText}`);
        lines.push(`**A (interrupted)**: ${event.answer}`);
      } else if (event.outcome) {
        // A failed attempt (composer cleanup plan, PR 1): one line, not a
        // Q/A pair — there is no answer to render, and no explanation can
        // exist for a row that never produced one.
        const messageSuffix = event.outcome.message ? ` — ${event.outcome.message}` : "";
        lines.push(
          `**Ask (${event.outcome.kind})** _(${formatTimestamp(event.t)})_: ${questionText} — ${event.outcome.phase}${messageSuffix}`,
        );
      } else {
        lines.push(`**Q** _(${formatTimestamp(event.t)})_: ${questionText}`);
        lines.push(`**A**: ${event.answer}`);
        for (const explanation of (event.askId && explanationsByParent.get(event.askId)) || []) {
          lines.push(`> Explanation: ${explanation.text}`);
        }
      }
    } else if (isChecklistEvent(event)) {
      lines.push(
        `**Checklist** _(${formatTimestamp(event.t)})_: ${event.itemId} — ${event.status}`,
      );
    } else if (isRecapEvent(event)) {
      lines.push(
        `## Recap (${formatClock(event.coverageStartMs)}–${formatClock(event.coverageEndMs)})`,
      );
      lines.push(event.text);
    } else if (isGapEvent(event)) {
      const who = event.channel === "mic" ? "me" : "them";
      lines.push(
        `_[gap: ${gapSeconds(event)} s of ${who} not transcribed — ${event.reason}] (${formatTimestamp(event.t)})_`,
      );
    } else if (isPartEvent(event)) {
      lines.push(`## Part ${event.index + 1} · resumed ${formatTimestamp(event.t)}`);
    } else if (isExplanationEvent(event) && orphanExplanations.has(event)) {
      // No parent ask exists anywhere in this log — render at the orphan's
      // own chronological position, with the parent id it names so a reader
      // can still tell what it was about, rather than vanish.
      lines.push(`> Explanation _(orphan, parent ${event.parentAskId} not found)_: ${event.text}`);
    }
    lines.push("");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}
