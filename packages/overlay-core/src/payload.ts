/**
 * The payload contract: `09-reimplementation-reference.md` §5 calls this
 * "the most load-bearing file in the repository." It assembles the model
 * request in the order prompt caching demands:
 *
 * ```
 * stable prefix   : instructions -> notes -> checklist
 * volatile suffix : transcript -> image -> question
 * ```
 *
 * **N8, non-negotiable: nothing in the stable prefix may depend on the clock
 * or the conversation.** {@link assembleStablePrefix} takes only
 * {@link PayloadStableInput} — instructions, notes, and checklist items, all
 * profile-derived — and nothing else; there is no parameter through which a
 * timestamp, a transcript fragment, or a question could reach it, and
 * `payload.test.ts`'s pinning test asserts this empirically (assembling the
 * same stable input twice with different volatile input around it and
 * checking the prefix is byte-identical), not just by the type signature.
 *
 * `notes` here covers both context/*.md files and the profile's
 * `history.md` digest content (`profile.ts`'s `listNotes`/`readHistory`) —
 * both are profile-derived, non-conversation, non-time-dependent material
 * read from the same folder as `profile.md` itself, so both belong in the
 * "notes" slot of the documented ordering rather than history.md being
 * treated as a fourth, undocumented section. See the Phase
 * 6 entry (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-6--profiles-and-the-payload-contract) for this judgment call.
 *
 * `confidential` (from `ProfileDocumentFields`) is not consumed here — it
 * travels alongside the assembled payload to the provider layer, which does
 * not exist yet (Phase 8, D13). This module only assembles text.
 */

export interface PayloadNote {
  /** A short, stable label for this note in the assembled prompt (e.g. a note's filename, or "History"). */
  title: string;
  content: string;
}

export interface PayloadChecklistItem {
  id: string;
  text: string;
}

export interface PayloadStableInput {
  instructions: string;
  notes: readonly PayloadNote[];
  checklist: readonly PayloadChecklistItem[];
}

export interface PayloadImageReference {
  ref: string;
}

export interface PayloadVolatileInput {
  transcript: string;
  image?: PayloadImageReference | null;
  question: string;
}

export interface AssembledPayload {
  stablePrefix: string;
  volatileSuffix: string;
  /** `stablePrefix` and `volatileSuffix` joined with a single blank line — the literal request text a provider call sends. */
  full: string;
}

/**
 * The stable prefix: instructions -> notes -> checklist, and *only* those —
 * see the module doc for why nothing else may ever be added to this
 * function's parameter list.
 */
export function assembleStablePrefix(input: PayloadStableInput): string {
  const sections: string[] = [input.instructions.trim()];

  if (input.notes.length > 0) {
    const notesBody = input.notes
      .map((note) => `### ${note.title}\n${note.content.trim()}`)
      .join("\n\n");
    sections.push(`## Notes\n${notesBody}`);
  }

  if (input.checklist.length > 0) {
    const checklistBody = input.checklist.map((item) => `- [${item.id}] ${item.text}`).join("\n");
    sections.push(`## Checklist\n${checklistBody}`);
  }

  return sections.join("\n\n");
}

/** The volatile suffix: transcript -> image -> question. */
export function assembleVolatileSuffix(input: PayloadVolatileInput): string {
  const sections: string[] = [`## Transcript\n${input.transcript.trim()}`];

  if (input.image) {
    sections.push(`## Screenshot\n${input.image.ref}`);
  }

  sections.push(`## Question\n${input.question.trim()}`);

  return sections.join("\n\n");
}

export function assemblePayload(
  stable: PayloadStableInput,
  volatile: PayloadVolatileInput,
): AssembledPayload {
  const stablePrefix = assembleStablePrefix(stable);
  const volatileSuffix = assembleVolatileSuffix(volatile);
  return { stablePrefix, volatileSuffix, full: `${stablePrefix}\n\n${volatileSuffix}` };
}
