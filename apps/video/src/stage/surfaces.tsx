import { Panel } from "@renderer/features/panel/panel";
import { Widget } from "@renderer/features/widget/widget";
import type { SessionEvent } from "@shared/types";
import { CALL } from "../call";

const noop = (): void => {};

const clock = (seconds: number): string =>
  `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** The real rail, in its own 280px window, on the right edge of the screen. */
export function Rail({ elapsedSeconds }: { elapsedSeconds: number }) {
  return (
    <Widget
      state="expanded"
      onToggleState={noop}
      side="right"
      paused={false}
      micMuted={false}
      onToggleMute={noop}
      onPause={noop}
      onResume={noop}
      onStop={noop}
      elapsed={clock(elapsedSeconds)}
      processing={0}
      panelVisible
      onTogglePanel={noop}
      panelShortcut="⌘ \"
      onCapture={noop}
      onOpenProfile={noop}
      onAsk={noop}
      askShortcut="⌘ ↩"
      checklist={{ done: CALL.checklistDone, total: CALL.checklist.length }}
      checklistActive={false}
      onShowChecklist={noop}
      scriptActive={false}
      onShowScript={noop}
    />
  );
}

/** The real panel, sized by its parent the way its own window sizes it. */
export function ThreadPanel({ events }: { events: readonly SessionEvent[] }) {
  return (
    <Panel
      tab="thread"
      onSelectTab={noop}
      onCollapse={noop}
      moved={false}
      onReturnToRail={noop}
      events={events}
      sessionStartedAt={CALL.startedAt}
      checklist={{
        items: CALL.checklist.map((text, index) => ({
          id: `item-${index}`,
          text,
          done: index < CALL.checklistDone,
          source: "profile" as const,
        })),
        done: CALL.checklistDone,
        total: CALL.checklist.length,
      }}
      profileName={CALL.profile.name}
      scripts={[]}
      sessionId={CALL.sessionId}
      profileSlug={CALL.profile.slug}
      meetingSlug={null}
      onToggleChecklistItem={noop}
      onAddChecklistItem={noop}
    />
  );
}
