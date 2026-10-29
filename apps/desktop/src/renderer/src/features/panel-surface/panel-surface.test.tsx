import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import type { SessionEvent } from "@shared/types";
import { captureEngine } from "@renderer/features/capture/capture-engine";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { PanelSurface } from "./panel-surface";

/** `renderWithProviders` always renders in `en` — read the copy through the same
 * catalog the component does, so a wording change cannot leave a stale test passing. */
const t = messages.en.panel;

const EVENTS: SessionEvent[] = [
  { t: 1_000, kind: "speech", speaker: "them", text: "so tell me about the migration" },
  { t: 25_000, kind: "ask", question: "what is D22?", answer: "the length-based cut" },
];

afterEach(() => {
  vi.restoreAllMocks();
});

/** Renders the panel window's surface with a live session and lets its asynchronous reads settle. */
async function renderSurface(
  overrides: Parameters<typeof installFakeApi>[0] = {},
): Promise<ReturnType<typeof installFakeApi>> {
  const state = installFakeApi({
    currentSession: { sessionId: "s1", profileSlug: "acme" },
    profiles: [{ name: "Acme", checklistText: "- one\n- two\n- three\n" }],
    ...overrides,
  });
  renderWithProviders(<PanelSurface />);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return state;
}

/**
 * The panel window's own surface (spec "Two windows, both protected"): it is
 * wiring, so these are wiring tests. Everything it shows arrives over IPC —
 * the session, the thread and the engine's state are all broadcasts — and
 * nothing it does touches audio.
 */
describe("PanelSurface", () => {
  it("renders the panel with the session's own start time and checklist counts", async () => {
    await renderSurface();

    expect(screen.getByTestId("panel")).toBeInTheDocument();
    expect(screen.getByTestId("panel-session-started")).toBeInTheDocument();
    expect(await screen.findByTestId("panel-badge-checklist")).toHaveTextContent("0/3");
  });

  it("shows app-wide scripts on the Script tab, never the profile's notes (ADR-0090)", async () => {
    const user = userEvent.setup();
    await renderSurface({
      profiles: [{ name: "Acme", notes: [{ filename: "cv.md", content: "My CV" }] }],
      scripts: [
        { filename: "Intro.md", title: "Intro", content: "Hello", revision: "r1", lastUsedAt: 1 },
      ],
    });

    await user.click(screen.getByRole("tab", { name: new RegExp(`^${t.script}`) }));

    expect(await screen.findByTestId("script-pane")).toHaveTextContent("Hello");
    expect(screen.getByTestId("panel-badge-script")).toHaveTextContent("1");
    expect(screen.queryByText("My CV")).not.toBeInTheDocument();
  });

  it("shows the thread the session is accumulating", async () => {
    await renderSurface({ threadEvents: EVENTS });

    expect(screen.getByTestId("thread-view")).toHaveTextContent("what is D22?");
    expect(screen.getByTestId("engine-status")).toBeInTheDocument();
  });

  it("keeps the selected tab as its own state", async () => {
    const user = userEvent.setup();
    await renderSurface();

    await user.click(screen.getByRole("tab", { name: new RegExp(`^${t.checklist}`) }));

    expect(screen.getByTestId("checklist-tab")).toBeInTheDocument();
    expect(screen.queryByTestId("thread-view")).not.toBeInTheDocument();
  });

  /**
   * The panel is a window now, so hiding it is an OS window state — it asks
   * main, which answers through the one thing that decides what is on screen
   * (`window-router.ts`'s `togglePanel`). A second hide path in the renderer
   * would leave the router believing the panel is still up.
   */
  it("asks main to hide its window from the panel's own collapse button", async () => {
    const user = userEvent.setup();
    const state = await renderSurface();

    await user.click(screen.getByRole("button", { name: t.collapse }));

    await waitFor(() => expect(state.panelCollapseCalls).toBe(1));
  });

  describe("the rail's Checklist row", () => {
    it("selects the tab main asks for", async () => {
      const state = await renderSurface();

      act(() => state.emitSelectTab("checklist"));

      expect(screen.getByRole("tab", { name: new RegExp(`^${t.checklist}`) })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });

    it("reports the tab it shows, on mount and on every change, so the rail can highlight", async () => {
      const user = userEvent.setup();
      const state = await renderSurface();
      await waitFor(() => expect(state.reportedTabs).toEqual(["thread"]));

      await user.click(screen.getByRole("tab", { name: new RegExp(`^${t.checklist}`) }));
      act(() => state.emitSelectTab("recaps"));

      await waitFor(() => expect(state.reportedTabs).toEqual(["thread", "checklist", "recaps"]));
    });
  });

  describe("placement", () => {
    it("offers Return beside rail only while main says the panel was moved by hand", async () => {
      const state = await renderSurface();
      expect(screen.queryByTestId("panel-return-to-rail")).not.toBeInTheDocument();

      act(() => state.emitPanelMoved(true));
      expect(screen.getByTestId("panel-return-to-rail")).toBeInTheDocument();

      act(() => state.emitPanelMoved(false));
      expect(screen.queryByTestId("panel-return-to-rail")).not.toBeInTheDocument();
    });

    it("starts with the answer main already holds", async () => {
      await renderSurface({ panelMoved: true });

      expect(await screen.findByTestId("panel-return-to-rail")).toBeInTheDocument();
    });

    it("asks main to dock it again from Return beside rail", async () => {
      const user = userEvent.setup();
      const state = await renderSurface({ panelMoved: true });

      await user.click(await screen.findByRole("button", { name: t.returnBesideRail }));

      await waitFor(() => expect(state.returnToRailCalls).toBe(1));
    });
  });

  /**
   * The rule a second window most easily breaks. `useSessionCapture` is
   * mounted by the widget's surface and by nothing else; a panel that also
   * mounted it would start a second engine run against the same session — and
   * on the way out, leave a microphone live with no owner.
   */
  it("never starts capture — the widget owns it", async () => {
    const start = vi.spyOn(captureEngine, "start");
    installFakeApi({ currentSession: { sessionId: "s1", profileSlug: "acme" } });

    renderWithProviders(<PanelSurface />);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(start).not.toHaveBeenCalled();
    expect(screen.queryByRole("meter")).not.toBeInTheDocument();
  });
});
