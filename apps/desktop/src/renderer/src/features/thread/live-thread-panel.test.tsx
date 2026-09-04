import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { LiveThreadPanel } from "./live-thread-panel";

/** Phase 9: manual screenshot capture is only enabled while a session is active — every test that clicks it seeds one. */
const ACTIVE_SESSION = { sessionId: "s1", profileSlug: "interview" };

describe("LiveThreadPanel", () => {
  it("clicking the capture button calls thread.captureScreenshot() and the resulting event appears in the thread", async () => {
    const user = userEvent.setup();
    installFakeApi({ currentSession: ACTIVE_SESSION });
    renderWithProviders(<LiveThreadPanel />);

    const button = await screen.findByRole("button", { name: "Capture screenshot" });
    await waitFor(() => expect(button).not.toBeDisabled());
    await user.click(button);

    await waitFor(() => expect(screen.getByRole("img")).toBeInTheDocument());
  });

  it("shows an error, and does not get stuck 'Capturing…', when no screen source is available", async () => {
    const user = userEvent.setup();
    installFakeApi({ currentSession: ACTIVE_SESSION, threadCaptureResult: null });
    renderWithProviders(<LiveThreadPanel />);

    const button = await screen.findByRole("button", { name: "Capture screenshot" });
    await waitFor(() => expect(button).not.toBeDisabled());
    await user.click(button);

    expect(await screen.findByText(/no screen source/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Capture screenshot" })).not.toBeDisabled();
  });

  it("the capture button is disabled while no session is active (Phase 9)", async () => {
    installFakeApi();
    renderWithProviders(<LiveThreadPanel />);

    expect(await screen.findByRole("button", { name: "Capture screenshot" })).toBeDisabled();
  });

  it("a scroll-down navigation broadcast moves the thread's own scroll position", async () => {
    const events = Array.from({ length: 10 }, (_, i) => ({
      t: i,
      kind: "checklist" as const,
      itemId: `c${i}`,
      status: "open",
    }));
    const state = installFakeApi({ currentSession: ACTIVE_SESSION, threadEvents: events });
    renderWithProviders(<LiveThreadPanel />);

    const thread = await screen.findByTestId("thread-view");
    thread.scrollTop = 0;

    act(() => state.emitThreadNavigate("scroll-down"));

    await waitFor(() => expect(thread.scrollTop).toBeGreaterThan(0));
  });
});
