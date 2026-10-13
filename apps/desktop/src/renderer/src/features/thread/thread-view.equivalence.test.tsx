import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEventLogWriter, readEventLog } from "@invisible-assistant/overlay-core/event-log";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { ThreadTestProviders } from "./test-thread-render";
import { ThreadView } from "./thread-view";

/**
 * This phase's single most important piece of evidence
 * (`docs/execution-plan.md` Phase 7's exit criterion, verbatim: "the live
 * view and a stored session render identically from the same events").
 *
 * There is no real session lifecycle yet (Phase 9), so "live" and "stored"
 * are demonstrated the way the task itself specifies:
 *
 * (a) **Live**: `<ThreadView>` is fed the *same* events one at a time,
 *     re-rendering after each — simulating live arrival exactly the way
 *     `use-thread-events.ts`'s `onEventAppended` subscription does in the
 *     real app.
 * (b) **Stored**: the *same* events are written to a real JSONL file via
 *     `@invisible-assistant/overlay-core/event-log`'s real writer, read back
 *     via its real (torn-line-tolerant) reader, and fed to a *fresh* mount
 *     of the *same* `<ThreadView>` component in one shot.
 *
 * Both paths call `projectThread` through the exact same component with no
 * separate "incremental" code path (see `thread-view.tsx`'s own doc
 * comment) — this test is the direct, executable proof that claim is true
 * in the actual implementation, not just true of the pure function in
 * isolation.
 */

const FIXTURE_EVENTS: SessionEvent[] = [
  { t: 1_000, kind: "speech", speaker: "them", text: "so tell me about the migration" },
  { t: 3_000, kind: "speech", speaker: "them", text: "how did it go for your team" }, // merges with the row above (2s < 8s window)
  { t: 5_000, kind: "speech", speaker: "me", text: "it went well, mostly" },
  { t: 6_000, kind: "speech", speaker: "me", text: "and how was your day", echo: true }, // flagged echo — same speaker as above, but NOT merged (echo status differs)
  {
    t: 20_000,
    kind: "screen",
    imageRef: "screenshots/shot-1.png",
    caption: "architecture diagram",
  },
  {
    t: 25_000,
    kind: "ask",
    question: "what is D22?",
    answer: "the length-based cut",
    imageRef: "screenshots/shot-1.png",
  }, // explicit Vision Ask attachment
  { t: 90_000, kind: "ask", question: "what is D23?", answer: "" }, // carries no imageRef — no attachment; also pending (empty answer)
  { t: 95_000, kind: "checklist", itemId: "c1", status: "done" },
  // A transcript gap (ADR-0037): one muted row, the same live and stored.
  { t: 97_000, kind: "gap", channel: "system", durationMs: 12_000, reason: "engine-down" },
];

/** Exactly two `<img>`s settle once loaded: the top-level screenshot row, and the one ask's attached screenshot. */
const EXPECTED_IMAGE_COUNT = 2;

function normalize(container: HTMLElement): string {
  // `data-render-count` legitimately differs between the two paths: the
  // live path re-renders each row across its own incremental history, the
  // stored path mounts everything fresh in one render. Every other
  // attribute and every piece of visible content must still match exactly.
  const clone = container.cloneNode(true) as HTMLElement;
  for (const el of Array.from(clone.querySelectorAll("[data-render-count]"))) {
    el.removeAttribute("data-render-count");
  }
  return clone.innerHTML;
}

let dir: string;
let filePath: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "overlay-desktop-thread-equivalence-"));
  filePath = join(dir, "events.jsonl");
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("ThreadView — live and stored render identically from the same events (Phase 7 exit criterion)", () => {
  it("renders byte-identical markup whether events arrive one at a time or are read back from a real JSONL file", async () => {
    // (a) Live: feed events one at a time, re-rendering after each.
    installFakeApi();
    const live = render(
      <ThreadTestProviders>
        <ThreadView events={FIXTURE_EVENTS.slice(0, 1)} />
      </ThreadTestProviders>,
    );
    for (let i = 1; i < FIXTURE_EVENTS.length; i += 1) {
      live.rerender(
        <ThreadTestProviders>
          <ThreadView events={FIXTURE_EVENTS.slice(0, i + 1)} />
        </ThreadTestProviders>,
      );
    }
    // Let both screenshot fetches (the async IPC round trip) settle before
    // capturing the final markup.
    await waitFor(() =>
      expect(live.container.querySelectorAll("img").length).toBe(EXPECTED_IMAGE_COUNT),
    );

    // (b) Stored: write the *same* events to a real file via the real
    // writer, read them back via the real reader, mount fresh, once.
    const writer = createEventLogWriter(filePath);
    for (const event of FIXTURE_EVENTS) await writer.append(event);
    const { events: readBackEvents } = await readEventLog(filePath);
    expect(readBackEvents).toEqual(FIXTURE_EVENTS);

    const stored = render(
      <ThreadTestProviders>
        <ThreadView events={readBackEvents} />
      </ThreadTestProviders>,
    );
    await waitFor(() =>
      expect(stored.container.querySelectorAll("img").length).toBe(EXPECTED_IMAGE_COUNT),
    );

    expect(normalize(stored.container)).toBe(normalize(live.container));
  });
});
