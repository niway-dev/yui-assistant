/**
 * The pure pieces of the manual Recap job (spec 2026-09-11 §7): the prompt
 * contract, chunking a bounded window of turns under a char budget, and
 * finding the latest recap in an event array. The job that actually calls a
 * provider (task 3) and its IPC (task 4) are not part of this package.
 */
import type { TranscriptTurn } from "./bounded-transcript";
import { isRecapEvent, type RecapEvent, type SessionEvent } from "./session-context";

export const RECAP_INSTRUCTIONS = `You maintain a running recap of one spoken conversation. Merge the previous
recap with the new conversation into one updated recap. Keep only what was
actually said; never infer or invent. When the new conversation corrects an
earlier point, keep the corrected version and drop the old one.

Output exactly these four sections, in this order, in the language of the
conversation, and nothing else:

## Summary
One sentence.

## Agreements
- bullet per agreement, or "- none"

## Open points
- bullet per unresolved question or disagreement, or "- none"

## Next steps
- bullet per action with who owns it when stated, or "- none"

Keep the whole recap under 200 words.`;

export const RECAP_CHUNK_MAX_CHARS = 16_000;

export function latestRecap(events: readonly SessionEvent[]): RecapEvent | null {
  let latest: RecapEvent | null = null;
  for (const event of events) {
    if (isRecapEvent(event) && (!latest || event.coverageEndMs > latest.coverageEndMs))
      latest = event;
  }
  return latest;
}

/**
 * The latest recap whose coverage ends at or before `cutoffMs` — `null`
 * cutoff (no capture owner, nothing to freeze) falls back to
 * {@link latestRecap} outright, matching a request with no cutoff at all
 * seeing the whole log.
 *
 * A request's cutoff is what it is frozen at (spec §7): `buildBoundedTranscript`
 * already bounds the raw turns by it, but a recap's own *summary* text has no
 * bound of its own unless a caller applies one before handing it in as a
 * checkpoint. Without this, a recap job finishing between a live request's
 * cutoff and the moment that request's own barrier resolves would let the
 * request's payload gain a "recap up to <a time after its own cutoff>"
 * section — content past its declared freeze point, silently. Choosing the
 * latest *qualifying* recap, rather than only ever using the newest one or
 * falling back to raw turns whenever the newest is too new, keeps the
 * checkpoint optimisation wherever an older recap still qualifies.
 */
export function latestRecapAt(
  events: readonly SessionEvent[],
  cutoffMs: number | null,
): RecapEvent | null {
  if (cutoffMs === null) return latestRecap(events);
  let latest: RecapEvent | null = null;
  for (const event of events) {
    if (
      isRecapEvent(event) &&
      event.coverageEndMs <= cutoffMs &&
      (!latest || event.coverageEndMs > latest.coverageEndMs)
    )
      latest = event;
  }
  return latest;
}

export function renderChunk(turns: readonly TranscriptTurn[]): string {
  return turns.map((turn) => (turn.gap ? turn.text : `${turn.speaker}: ${turn.text}`)).join("\n");
}

export function chunkTurns(turns: readonly TranscriptTurn[], maxChars: number): TranscriptTurn[][] {
  const chunks: TranscriptTurn[][] = [];
  let current: TranscriptTurn[] = [];
  let size = 0;
  for (const turn of turns) {
    const line = `${turn.speaker}: ${turn.text}`.length + 1;
    if (current.length > 0 && size + line > maxChars) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(turn);
    size += line;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

export function recapUserContent(previous: string | null, chunk: string): string {
  return `## Previous recap\n${previous?.trim() || "(none)"}\n\n## New conversation\n${chunk}`;
}

export function recapLead(text: string): string {
  const lines = text.split("\n").map((l) => l.trim());
  const i = lines.findIndex((l) => l.toLowerCase() === "## summary");
  const after =
    i >= 0 ? lines.slice(i + 1).find((l) => l.length > 0 && !l.startsWith("#")) : undefined;
  return after ?? lines.find((l) => l.length > 0) ?? "";
}
