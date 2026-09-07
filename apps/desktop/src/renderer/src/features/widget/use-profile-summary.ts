import { useEffect, useState } from "react";

export interface ProfileSummary {
  name: string;
  /** How many note files this profile carries — `ProfileEditorSnapshotDto.notes.length`. */
  documents: number;
  /** How many checklist items it carries — the non-empty lines of the checklist file. */
  items: number;
  /**
   * The panel's Checklist badge (spec "The panel — Checklist").
   *
   * `done` is `0` and stays `0` until the Checklist tab itself exists —
   * nothing in the app marks an item done yet, and this is the profile's own
   * checklist, not a session's progress through it. `total` is `items` under
   * the name the badge reads it by.
   */
  checklist: { done: number; total: number };
}

/**
 * The widget's profile line: "what this session is answering from", read
 * from the profile itself rather than from anything the session stores
 * (spec "Widget — expanded").
 *
 * `null` until the snapshot arrives, and `null` for a slug that no longer
 * resolves — the widget shows the slug it was given rather than invented
 * counts. The two counts are computed exactly as Home computes them, off
 * `notes` and the checklist's own text; there is no stored count anywhere to
 * read instead.
 */
export function useProfileSummary(slug: string | null): ProfileSummary | null {
  const [summary, setSummary] = useState<ProfileSummary | null>(null);

  useEffect(() => {
    if (!slug) {
      setSummary(null);
      return;
    }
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
        checklist: { done: 0, total: items.length },
      });
    });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  return summary;
}
