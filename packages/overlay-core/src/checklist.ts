/**
 * `checklist.md`: the plain-markdown list of things not to forget, per
 * `09-reimplementation-reference.md` §5 and D16.
 *
 * D16 keeps v1 deliberately unstateful: the model reads the list and the
 * transcript and judges what is still open from context — there is no
 * "ticked" state stored anywhere yet, only the *shape* a future v2 event
 * stream (`ChecklistEvent.itemId`, `session-context.ts`) can reference. That
 * is why item ids here are derived from the item's own text rather than
 * stored as separate persisted state: a deterministic, content-addressed id
 * is "stable" in the sense that matters now (the same text always yields the
 * same id, regardless of the other items' order), without inventing a
 * storage concept D16 explicitly defers. See the Phase 6
 * entry (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-6--profiles-and-the-payload-contract) for the full reasoning behind this call.
 *
 * File shape: one item per line, written as a plain markdown bullet
 * (`- text`). A GitHub-style checkbox marker (`- [ ] text` / `- [x] text`) is
 * also accepted on read — v1 has no ticked state to preserve, so the marker
 * is stripped and ignored, never round-tripped. Blank lines and any line not
 * starting with `-`/`*` are ignored on parse (not treated as items) and are
 * not preserved by `serializeChecklist` — this file is a list of items, not
 * a general-purpose document with unknown content to round-trip the way
 * `profile.md`'s frontmatter is.
 */

import { createHash } from "node:crypto";

export interface ChecklistItem {
  id: string;
  text: string;
}

const BULLET_PATTERN = /^[-*][ \t]+(.*)$/;
const CHECKBOX_PATTERN = /^\[[ xX]\][ \t]+(.*)$/;

function normalizeForId(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Deterministic, content-addressed id: the first 10 hex characters of the
 * SHA-256 digest of the normalised text. `existingIds` disambiguates two
 * items with the same (or same-normalised) text within one checklist by
 * appending `-2`, `-3`, ... in order of appearance — still fully
 * deterministic given the same file content in the same order.
 */
export function deriveChecklistItemId(text: string, existingIds?: ReadonlySet<string>): string {
  const digest = createHash("sha256").update(normalizeForId(text)).digest("hex").slice(0, 10);
  if (!existingIds?.has(digest)) return digest;
  let suffix = 2;
  let candidate = `${digest}-${suffix}`;
  while (existingIds.has(candidate)) {
    suffix += 1;
    candidate = `${digest}-${suffix}`;
  }
  return candidate;
}

export function parseChecklist(raw: string): ChecklistItem[] {
  const items: ChecklistItem[] = [];
  const ids = new Set<string>();

  for (const rawLine of raw.split("\n")) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    const bulletMatch = BULLET_PATTERN.exec(line);
    if (!bulletMatch) continue;

    let text = bulletMatch[1]!;
    const checkboxMatch = CHECKBOX_PATTERN.exec(text);
    if (checkboxMatch) text = checkboxMatch[1]!;

    text = text.trim();
    if (text.length === 0) continue;

    const id = deriveChecklistItemId(text, ids);
    ids.add(id);
    items.push({ id, text });
  }

  return items;
}

export function serializeChecklist(items: readonly ChecklistItem[]): string {
  if (items.length === 0) return "";
  return `${items.map((item) => `- ${item.text}`).join("\n")}\n`;
}
