import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { NoticesSection } from "./notices-section";

describe("NoticesSection", () => {
  it("shows the notices text from main inside the window, in a scrollable region", async () => {
    installFakeApi({
      noticesText: "NVIDIA Parakeet CC-BY-4.0\nApache License text",
    });
    renderWithProviders(<NoticesSection />);

    const viewer = await screen.findByRole("region", {
      name: "Third-party notices text",
    });
    expect(viewer).toHaveTextContent("NVIDIA Parakeet CC-BY-4.0");
    expect(viewer).toHaveTextContent("Apache License text");
    // Focusable, so the keyboard can scroll it; no native tooltip.
    expect(viewer).toHaveAttribute("tabindex", "0");
    expect(viewer).not.toHaveAttribute("title");
  });

  it("says so when the notices file is missing instead of showing an empty box", async () => {
    installFakeApi({ noticesText: null });
    renderWithProviders(<NoticesSection />);

    expect(await screen.findByText("The notices file was not found in this build.")).toBeVisible();
    expect(screen.queryByRole("region", { name: "Third-party notices text" })).toBeNull();
  });
});
