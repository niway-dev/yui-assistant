/**
 * A profile's `checklist.md` as the lines Home lists: one per bullet, with
 * the bullet and any `[ ]`/`[x]` box removed. Display only — the session's
 * own checklist is seeded in main by `parseChecklist` (overlay-core), which
 * this does not replace.
 */
export function checklistLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) =>
      line
        .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "")
        .replace(/^\[[ xX]\]\s*/, "")
        .trim(),
    )
    .filter((line) => line.length > 0);
}
