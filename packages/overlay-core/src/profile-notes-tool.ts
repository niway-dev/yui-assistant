/**
 * The one safe, read-only tool (`09-reimplementation-reference.md` §6's own
 * table): "`searchProfileNotes(query)` — Read the selected profile's allowed
 * markdown only... No approval; it is part of the chosen session context."
 *
 * Built directly on `profile.ts`'s existing `listNotes` — this module adds
 * no new storage, no new filesystem root, and no new approval concept: it
 * simply searches the same `context/*.md` files the profile editor already
 * reads and writes. Deliberately excludes `history.md` and `checklist.md` —
 * the spec's own wording scopes this tool to "the selected profile's allowed
 * markdown," which in `09` §6's own architecture diagram is the notes a
 * person wrote, not the session's own working state (both of which already
 * reach the model unconditionally through the stable prefix — see
 * `payload.ts` — so this tool exists to let the model *re-find* something
 * specific mid-answer, not to duplicate what it was already given).
 */

import { listNotes } from "./profile";

export interface ProfileNoteMatch {
  filename: string;
  /** Up to three matching lines, verbatim, joined with newlines — enough for the model to quote or ground an answer without the whole file. */
  snippet: string;
}

export interface SearchProfileNotesResult {
  query: string;
  matches: ProfileNoteMatch[];
}

const MAX_MATCHING_LINES_PER_NOTE = 3;

/**
 * A simple, case-insensitive substring search over every line of every note
 * in `context/*.md` for the given profile. Deliberately not fuzzy or
 * embeddings-based (D8: "No RAG, no embeddings") — this product's notes are
 * small, hand-written markdown files, not a corpus that needs a real search
 * engine.
 */
export async function searchProfileNotes(
  profilesRoot: string,
  slug: string,
  query: string,
): Promise<SearchProfileNotesResult> {
  const trimmedQuery = query.trim();
  if (trimmedQuery.length === 0) {
    return { query: trimmedQuery, matches: [] };
  }

  const notes = await listNotes(profilesRoot, slug);
  const needle = trimmedQuery.toLowerCase();
  const matches: ProfileNoteMatch[] = [];

  for (const note of notes) {
    const matchingLines = note.content
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && line.toLowerCase().includes(needle));

    if (matchingLines.length > 0) {
      matches.push({
        filename: note.filename,
        snippet: matchingLines.slice(0, MAX_MATCHING_LINES_PER_NOTE).join("\n"),
      });
    }
  }

  return { query: trimmedQuery, matches };
}
