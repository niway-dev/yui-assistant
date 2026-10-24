import { screen } from "@testing-library/react";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { beforeEach, describe, expect, it } from "vitest";
import { Meter } from "./meter";

describe("Meter", () => {
  beforeEach(() => {
    installFakeApi();
  });

  it("renders a moving bar only when active, sized from the real level", () => {
    renderWithProviders(<Meter label="MIC" state="active" level={0.5} />);

    const track = screen.getByRole("meter", { name: "MIC" });
    expect(track).toHaveAttribute("aria-valuenow", "50");
    expect(track.querySelector("[style]")).toHaveStyle({ width: "50%" });
  });

  it.each([
    ["available", "Off"],
    ["denied", "Denied"],
    ["unavailable", "Unavailable"],
  ] as const)("renders a distinct '%s' status word, not a bar, for state=%s", (state, word) => {
    renderWithProviders(<Meter label="SYS" state={state} level={0.9} />);

    expect(screen.getByText(word)).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: "SYS" })).toHaveAttribute("aria-valuenow", "0");
  });

  it("never renders the same visible content for 'off' (not requested) and 'active but silent'", () => {
    const { unmount } = renderWithProviders(<Meter label="MIC" state="available" level={0} />);
    const offText = screen.getByRole("meter").textContent;
    unmount();

    renderWithProviders(<Meter label="MIC" state="active" level={0} />);
    const activeSilentText = screen.getByRole("meter").textContent;

    // "Off" renders a status word; "active but silent" renders an (empty) bar
    // element with no status word at all — the two must never read the same.
    expect(offText).not.toBe(activeSilentText);
  });

  it("clamps the displayed percentage to [0, 100] even for an out-of-range level", () => {
    renderWithProviders(<Meter label="MIC" state="active" level={1.5} />);
    expect(screen.getByRole("meter")).toHaveAttribute("aria-valuenow", "100");
  });

  it.each(["bars", "ticks"] as const)(
    "shows 'Muted' and data-muted in the %s variant, keeping the real state",
    (variant) => {
      renderWithProviders(<Meter label="MIC" state="active" level={0.8} variant={variant} muted />);

      expect(screen.getByText("Muted")).toBeInTheDocument();
      const meter = screen.getByRole("meter", { name: "MIC" });
      expect(meter).toHaveAttribute("aria-valuenow", "0");
      expect(meter.closest("[data-state]")).toHaveAttribute("data-state", "active");
      expect(meter.closest("[data-state]")).toHaveAttribute("data-muted", "true");
    },
  );
});
