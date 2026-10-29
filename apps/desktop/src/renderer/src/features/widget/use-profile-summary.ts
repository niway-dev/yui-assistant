import { useEffect, useState } from "react";
import type { ProfileNoteDto } from "@shared/types";

export interface ProfileSummary {
  name: string;
  /** How many note files this profile carries — `ProfileEditorSnapshotDto.notes.length`. */
  documents: number;
  /** How many checklist items it carries — the non-empty lines of the checklist file. */
  items: number;
  /** Read by the answer-model line: a confidential profile answers on this Mac. */
  confidential: boolean;
  /** The profile's reference notes, in snapshot order — what the Script tab reads. */
  notes: ProfileNoteDto[];
  /** The profile's `model:` override, when it has one. */
  model?: string;
}

/**
 * The widget's profile line: "what this session is answering from", read
 * from the profile itself (counts and the notes) rather than from anything the session stores
 * (spec "Widget — expanded").
 *
 * `undefined` until the snapshot arrives, and `null` for no slug or a slug
 * that no longer resolves — the widget shows the slug it was given rather than
 * invented counts. The two are kept apart so a reader that depends on the
 * profile (the answer model) can wait instead of guessing without it. The two counts are computed exactly as Home computes them, off
 * `notes` and the checklist's own text; there is no stored count anywhere to
 * read instead.
 */
export function useProfileSummary(slug: string | null): ProfileSummary | null | undefined {
  const [summary, setSummary] = useState<ProfileSummary | null | undefined>(undefined);

  useEffect(() => {
    if (!slug) {
      setSummary(null);
      return;
    }
    setSummary(undefined);
    let cancelled = false;
    void window.api.profiles.get(slug).then((snapshot) => {
      if (cancelled) return;
      if (!snapshot) {
        setSummary(null);
        return;
      }
      const items = snapshot.checklist.text.split("\n").filter((line) => line.trim().length > 0);
      setSummary({
        name: snapshot.document.name,
        documents: snapshot.notes.length,
        items: items.length,
        notes: snapshot.notes,
        confidential: snapshot.document.confidential,
        ...(snapshot.document.model ? { model: snapshot.document.model } : {}),
      });
    });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  return summary;
}
