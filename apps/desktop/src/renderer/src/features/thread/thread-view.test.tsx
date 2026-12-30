import { act, createRef } from "react";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { ThreadTestProviders } from "./test-thread-render";
import { ThreadView, type ThreadViewHandle } from "./thread-view";

const MIXED_EVENTS: SessionEvent[] = [
  { t: 1, kind: "speech", speaker: "them", text: "hello" },
  { t: 2, kind: "screen", imageRef: "screenshots/a.png" },
  // A Vision Ask carries its own attachment. The two images this fixture
  // renders are therefore the standalone capture and this Ask's own image —
  // no projection rule infers the second from the first.
  { t: 3, kind: "ask", question: "q1", answer: "a1", imageRef: "screenshots/b.png" },
  { t: 4, kind: "checklist", itemId: "c1", status: "done" },
];

const RECAP_EVENT: SessionEvent = {
  t: 5,
  kind: "recap",
  recapId: "r1",
  coverageStartMs: 0,
  coverageEndMs: 5,
  text: "## Summary\nA compact recap card's lead.",
  modelId: "gemini-2.5-flash",
  chunks: 1,
} as unknown as SessionEvent;

describe("ThreadView", () => {
  it("shows an empty-state message when there are no events yet", () => {
    installFakeApi();
    render(
      <ThreadTestProviders>
        <ThreadView events={[]} />
      </ThreadTestProviders>,
    );
    expect(screen.getByText(/nothing yet/i)).toBeInTheDocument();
  });

  it("renders one component per row kind, dispatched from the projection", async () => {
    installFakeApi();
    const { container } = render(
      <ThreadTestProviders>
        <ThreadView events={MIXED_EVENTS} />
      </ThreadTestProviders>,
    );
    expect(container.querySelector('[data-row-key="speech-1"]')).toBeInTheDocument();
    expect(container.querySelector('[data-row-key="screen-2"]')).toBeInTheDocument();
    expect(container.querySelector('[data-row-key="ask-3"]')).toBeInTheDocument();
    expect(container.querySelector('[data-row-key="checklist-4-c1"]')).toBeInTheDocument();
    // Lets the screenshot row's own async getScreenshot() fetch settle
    // before the test ends.
    await waitFor(() => expect(screen.getAllByRole("img")).toHaveLength(2));
  });

  it("renders rows in chronological order regardless of input order (projectThread's own defensive sort)", async () => {
    installFakeApi();
    const { container } = render(
      <ThreadTestProviders>
        <ThreadView events={[...MIXED_EVENTS].reverse()} />
      </ThreadTestProviders>,
    );
    const keys = Array.from(container.querySelectorAll("[data-row-key]")).map((el) =>
      el.getAttribute("data-row-key"),
    );
    expect(keys).toEqual(["speech-1", "screen-2", "ask-3", "checklist-4-c1"]);
    await waitFor(() => expect(screen.getAllByRole("img")).toHaveLength(2));
  });

  it("renders a recap row as a compact card with its lead and coverage", async () => {
    installFakeApi();
    render(
      <ThreadTestProviders>
        <ThreadView events={[...MIXED_EVENTS, RECAP_EVENT]} />
      </ThreadTestProviders>,
    );
    const card = screen.getByTestId("recap-card");
    expect(card).toHaveAttribute("data-row-key", "recap-r1");
    expect(card).toHaveTextContent("A compact recap card's lead.");
    await waitFor(() => expect(screen.getAllByRole("img")).toHaveLength(2));
  });

  describe("navigation via the imperative handle", () => {
    const ASK_EVENTS: SessionEvent[] = [
      { t: 1, kind: "ask", question: "q1", answer: "a1" },
      { t: 2, kind: "ask", question: "q2", answer: "" }, // pending — never navigable
      { t: 3, kind: "ask", question: "q3", answer: "a3" },
    ];

    it("focusNextAnswer/focusPreviousAnswer only ever land on a completed ask", () => {
      installFakeApi();
      const ref = createRef<ThreadViewHandle>();
      const { container } = render(
        <ThreadTestProviders>
          <ThreadView ref={ref} events={ASK_EVENTS} />
        </ThreadTestProviders>,
      );

      act(() => ref.current?.focusNextAnswer());
      expect(container.querySelector('[data-row-key="ask-1"][data-focused="true"]')).toBeTruthy();

      act(() => ref.current?.focusNextAnswer());
      // Skips the pending ask-2, lands on ask-3.
      const focusedAfterSecond = container.querySelector('[data-focused="true"]');
      expect(focusedAfterSecond?.getAttribute("data-row-key")).toBe("ask-3");

      act(() => ref.current?.focusNextAnswer());
      // Wraps back around to ask-1.
      const focusedAfterWrap = container.querySelector('[data-focused="true"]');
      expect(focusedAfterWrap?.getAttribute("data-row-key")).toBe("ask-1");
    });

    it("focusPreviousAnswer moves backward and wraps to the last completed ask", () => {
      installFakeApi();
      const ref = createRef<ThreadViewHandle>();
      const { container } = render(
        <ThreadTestProviders>
          <ThreadView ref={ref} events={ASK_EVENTS} />
        </ThreadTestProviders>,
      );

      act(() => ref.current?.focusPreviousAnswer());
      const focused = container.querySelector('[data-focused="true"]');
      expect(focused?.getAttribute("data-row-key")).toBe("ask-3");
    });

    it("is a safe no-op with zero completed asks", () => {
      installFakeApi();
      const ref = createRef<ThreadViewHandle>();
      render(
        <ThreadTestProviders>
          <ThreadView ref={ref} events={[{ t: 1, kind: "ask", question: "q", answer: "" }]} />
        </ThreadTestProviders>,
      );
      expect(() => act(() => ref.current?.focusNextAnswer())).not.toThrow();
      expect(() => act(() => ref.current?.focusPreviousAnswer())).not.toThrow();
    });

    it("scrollBy adjusts the thread container's own scrollTop, up and down", async () => {
      installFakeApi();
      const ref = createRef<ThreadViewHandle>();
      const { getByTestId } = render(
        <ThreadTestProviders>
          <ThreadView ref={ref} events={MIXED_EVENTS} />
        </ThreadTestProviders>,
      );
      const thread = getByTestId("thread-view");
      thread.scrollTop = 100;

      act(() => ref.current?.scrollBy("down"));
      expect(thread.scrollTop).toBeGreaterThan(100);

      const afterDown = thread.scrollTop;
      act(() => ref.current?.scrollBy("up"));
      expect(thread.scrollTop).toBeLessThan(afterDown);

      await waitFor(() => expect(screen.getAllByRole("img")).toHaveLength(2));
    });
  });
});

describe("ThreadView — tail", () => {
  /** jsdom lays nothing out: give the container a height to scroll within. */
  function sized(thread: HTMLElement): { grow: (height: number) => void } {
    let scrollHeight = 500;
    Object.defineProperty(thread, "clientHeight", { value: 200, configurable: true });
    Object.defineProperty(thread, "scrollHeight", {
      get: () => scrollHeight,
      configurable: true,
    });
    return { grow: (height) => (scrollHeight = height) };
  }

  const view = (tail: string) => (
    <ThreadTestProviders>
      <ThreadView events={[]} tail={<p>{tail}</p>} tailKey={tail} />
    </ThreadTestProviders>
  );

  it("follows a growing tail while the person is at the bottom, and not once they scroll up", () => {
    installFakeApi();
    const { getByTestId, rerender } = render(view("one"));
    const thread = getByTestId("thread-view");
    const layout = sized(thread);

    layout.grow(600);
    rerender(view("one two"));
    expect(thread.scrollTop).toBe(600);

    thread.scrollTop = 100;
    fireEvent.scroll(thread);
    layout.grow(700);
    rerender(view("one two three"));
    expect(thread.scrollTop).toBe(100);
  });
});
