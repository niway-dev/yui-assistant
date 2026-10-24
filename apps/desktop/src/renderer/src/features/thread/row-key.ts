import type { ThreadRow } from "@invisible-assistant/overlay-core/thread-view";

/**
 * A stable React key per row — content-derived, never the row's position in
 * the array. `projectThread` (`packages/overlay-core/src/thread-view.ts`) is
 * called fresh on every `events` change (`thread-view.tsx`'s own doc
 * comment) and allocates a brand-new row array — and brand-new row objects —
 * every time, even for rows whose content genuinely hasn't changed. A stable
 * key is what lets React correctly reuse each row's DOM node across that
 * recomputation, which in turn is what makes value-based `React.memo` on
 * each leaf bubble actually skip re-rendering (see `speech-bubble.tsx` and
 * its siblings).
 *
 * Speech rows key on `startedAt`: a merge only ever extends an *existing*
 * row's `text`/`endedAt` (`thread-view.ts`'s own merge logic), never changes
 * when a merged fragment *started* — so `startedAt` is stable across merges,
 * unlike `endedAt`.
 */
export function rowKey(row: ThreadRow): string {
  switch (row.kind) {
    case "speech":
      return `speech-${row.startedAt}`;
    case "screen":
      return `screen-${row.t}`;
    case "ask":
      return `ask-${row.t}`;
    case "checklist":
      return `checklist-${row.t}-${row.itemId}`;
    case "recap":
      return `recap-${row.recapId}`;
    case "gap":
      return `gap-${row.channel}-${row.t}`;
    case "part":
      return `part-${row.index}`;
    default: {
      const exhaustive: never = row;
      throw new Error(`row-key: unhandled row kind: ${JSON.stringify(exhaustive)}`);
    }
  }
}
