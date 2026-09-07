import { ShortcutsSection } from "@renderer/features/settings/shortcuts-section";
import { Card } from "@renderer/ui/card";

/**
 * The Shortcuts sidebar page — the same `ShortcutsSection` Settings has
 * always shown, now also reachable on its own (`docs/execution-plan.md`
 * two-surface session flow, Task 8). Settings keeps its own copy too: this
 * task only adds the new entry point, it does not restructure Settings.
 */
export function ShortcutsPage() {
  return (
    <Card>
      <ShortcutsSection />
    </Card>
  );
}
