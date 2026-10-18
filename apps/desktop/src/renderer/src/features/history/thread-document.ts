export interface ThreadDocumentCall {
  startedAt: number;
  /** "3 Sep · 10:00 · Sales" — date, time and profile, already formatted. */
  heading: string;
  /** The call's own summary text, or `null` when it has none. */
  summary: string | null;
  /** The call's transcript as text. Read only when the document includes transcripts. */
  transcript: string | null;
}

export interface ThreadDocumentLabels {
  noSummary: string;
  transcriptHeading: string;
  noTranscript: string;
}

/**
 * A thread as one markdown document, ready for the clipboard: the thread's
 * name, then each of its calls oldest first with its summary (and, on
 * request, its transcript). It lists exactly the calls it is given and
 * orders them itself, so the caller cannot reorder a thread by accident.
 */
export function buildThreadDocument(
  name: string,
  calls: readonly ThreadDocumentCall[],
  labels: ThreadDocumentLabels,
  options: { withTranscripts: boolean },
): string {
  const blocks = [`# ${name}`];
  for (const call of [...calls].sort((a, b) => a.startedAt - b.startedAt)) {
    blocks.push(`## ${call.heading}`);
    blocks.push(call.summary?.trim() ? call.summary.trim() : `_${labels.noSummary}_`);
    if (options.withTranscripts) {
      blocks.push(`### ${labels.transcriptHeading}`);
      blocks.push(call.transcript?.trim() ? call.transcript.trim() : `_${labels.noTranscript}_`);
    }
  }
  return `${blocks.join("\n\n")}\n`;
}
