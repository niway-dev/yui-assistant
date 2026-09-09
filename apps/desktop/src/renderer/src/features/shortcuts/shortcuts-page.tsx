import { ShortcutsSection } from "@renderer/features/settings/shortcuts-section";

/**
 * The Shortcuts sidebar page — the same `ShortcutsSection` Settings has
 * always shown, now also reachable on its own (`docs/execution-plan.md`
 * two-surface session flow, Task 8). Settings keeps its own copy too: this
 * task only adds the new entry point, it does not restructure Settings.
 *
 * No `Card` around it: the section renders its own, and once cards carry a
 * visible border the wrapper showed up as a second frame drawn 12px outside
 * the first one.
 */
export function ShortcutsPage() {
  return <ShortcutsSection />;
}
