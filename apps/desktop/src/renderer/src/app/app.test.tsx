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

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("is present from the very first render when the initial state says capture is visible", () => {
    renderWithProviders(<App />, undefined, true);

    expect(screen.getByRole("status")).toHaveTextContent(/not protected/i);
  });

  it("appears live when the override changes after mount, without a remount", async () => {
    installFakeApi();
    renderWithProviders(<App />, undefined, false);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    // Simulates the change arriving from outside this window (any other
    // caller of the same IPC handler would broadcast identically) — exactly
    // the path `onCaptureVisibleChanged` (capture-visibility-context.tsx)
    // exists to catch, distinct from the initial-render path above.
    await act(() => window.api.overlay.setCaptureVisible(true));

    expect(screen.getByRole("status")).toHaveTextContent(/not protected/i);
  });
});
