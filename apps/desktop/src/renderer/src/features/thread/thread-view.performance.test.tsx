import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { ThreadTestProviders } from "./test-thread-render";
import { ThreadView } from "./thread-view";

function speech(speaker: "them" | "me", t: number, text: string): SessionEvent {
  return { t, kind: "speech", speaker, text };
}

describe("ThreadView — stays readable through a long meeting (Phase 7 exit criterion)", () => {
  it("an earlier, finalized row's own render count never increases as further, unrelated events are appended, while a genuine merge at the tail still re-renders exactly once", () => {
    installFakeApi();

    // 50 speech events, strictly alternating speaker so no two are ever
    // adjacent same-speaker — every one of these creates a brand-new row
    // that is never touched again by anything later. Then two final,
    // same-speaker, close-in-time events that genuinely DO merge — proving
    // the render-count instrumentation is a real, working measurement, not
    // a count that just always reads 1 regardless of what happens.
    const events: SessionEvent[] = [];
    events.push(speech("them", 0, "turn 0"));
    for (let i = 1; i < 50; i += 1) {
      events.push(speech(i % 2 === 0 ? "them" : "me", i * 1000, `turn ${i}`));
    }
    events.push(speech("them", 50_000, "final a")); // new row (event at i=49 above was "me")
    events.push(speech("them", 50_500, "final b")); // merges into the row above (500ms < 8s window)

    const { container, rerender } = render(
      <ThreadTestProviders>
        <ThreadView events={events.slice(0, 1)} />
      </ThreadTestProviders>,
    );

    for (let i = 1; i < events.length; i += 1) {
      rerender(
        <ThreadTestProviders>
          <ThreadView events={events.slice(0, i + 1)} />
        </ThreadTestProviders>,
      );
    }

    const firstRow = container.querySelector('[data-row-key="speech-0"]');
    const mergedRow = container.querySelector('[data-row-key="speech-50000"]');

    expect(firstRow).not.toBeNull();
    expect(mergedRow).not.toBeNull();

    // The very first row was created on the first render and never changed
    // again — 49 further unrelated appends, plus the merge at the very end
    // of the sequence, must not have re-rendered it even once more.
    expect(firstRow?.getAttribute("data-render-count")).toBe("1");

    // The merged row, by contrast, genuinely changed content (its `text`
    // and `endedAt` both changed on the final append) — real evidence the
    // memo comparator does let a genuine change through, not just always
    // skipping.
    expect(mergedRow?.getAttribute("data-render-count")).toBe("2");
    expect(mergedRow).toHaveTextContent("final a final b");
  });
});
