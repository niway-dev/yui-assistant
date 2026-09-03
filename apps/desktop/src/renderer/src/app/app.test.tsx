import { act, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { App } from "./app";

/**
 * docs/adr/0008-debug-capture-visibility-toggle.md: the banner is the
 * app-wide, impossible-to-miss signal that content protection is currently
 * suspended. `main.tsx` fetches the real state before the first paint
 * (mirroring how it already does for settings) specifically so there is no
 * frame where the banner is wrongly absent — a demo recording could start in
 * that exact frame. `renderWithProviders`'s `captureVisible` argument stands
 * in for that fetch here.
 */
describe("App capture-visibility banner", () => {
  beforeEach(() => {
    installFakeApi();
  });

  it("is absent when protection is on (the default)", () => {
    renderWithProviders(<App />, undefined, false);

    expect(screen.queryByText(/not protected/i)).not.toBeInTheDocument();
  });

  it("is present from the very first render when the initial state says capture is visible", () => {
    renderWithProviders(<App />, undefined, true);

    expect(screen.getByText(/not protected/i)).toBeInTheDocument();
  });

  it("appears live when the override changes after mount, without a remount", async () => {
    installFakeApi();
    renderWithProviders(<App />, undefined, false);
    expect(screen.queryByText(/not protected/i)).not.toBeInTheDocument();

    // Simulates the change arriving from outside this window (any other
    // caller of the same IPC handler would broadcast identically) — exactly
    // the path `onCaptureVisibleChanged` (capture-visibility-context.tsx)
    // exists to catch, distinct from the initial-render path above.
    await act(() => window.api.overlay.setCaptureVisible(true));

    expect(screen.getByText(/not protected/i)).toBeInTheDocument();
  });
});

/**
 * docs/execution-plan.md Phase 3: the click-through banner is a separate,
 * visually distinct indicator from the capture-visible one above — same
 * "fetched before first paint, broadcast live" shape, deliberately different
 * copy/colour (see app.module.css) so a screenshot can never confuse the two.
 * Mirrors the capture-visibility describe block's exact three-case shape.
 */
describe("App click-through banner", () => {
  beforeEach(() => {
    installFakeApi();
  });

  it("is absent when click-through is off (the default)", () => {
    renderWithProviders(<App />, undefined, false, false);

    expect(screen.queryByText(/click-through/i)).not.toBeInTheDocument();
  });

  it("is present from the very first render when the initial state says click-through is on", () => {
    renderWithProviders(<App />, undefined, false, true);

    expect(screen.getByText(/click-through/i)).toBeInTheDocument();
  });

  it("appears live when click-through changes after mount, without a remount", async () => {
    installFakeApi();
    renderWithProviders(<App />, undefined, false, false);
    expect(screen.queryByText(/click-through/i)).not.toBeInTheDocument();

    // Simulates a change made from outside this window — including the
    // toggleClickThrough global shortcut handler, which broadcasts through
    // the exact same overlay:click-through-changed channel.
    await act(() => window.api.overlay.setClickThrough(true));

    expect(screen.getByText(/click-through/i)).toBeInTheDocument();
  });

  it("never renders the same text as the capture-visible banner, even when both are active", () => {
    renderWithProviders(<App />, undefined, true, true);

    const statuses = screen.getAllByRole("status");
    expect(statuses).toHaveLength(2);
    expect(statuses[0]?.textContent).not.toBe(statuses[1]?.textContent);
  });
});
