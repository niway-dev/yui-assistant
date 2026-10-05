import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DOWNLOAD_URL } from "@/config";
import { LandingPage } from "../landing-page";

describe("LandingPage", () => {
  it("renders exactly one h1 with the English headline, in English", () => {
    render(<LandingPage locale="en" pathname="/en" />);

    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent("You talk.");
    expect(headings[0]).toHaveTextContent("Yui keeps up.");
  });

  it("renders every Download button pointing at DOWNLOAD_URL, in English", () => {
    render(<LandingPage locale="en" pathname="/en" />);

    const downloadLinks = screen.getAllByRole("link", { name: /download yui for mac/i });
    expect(downloadLinks.length).toBeGreaterThanOrEqual(2);
    for (const link of downloadLinks) {
      expect(link).toHaveAttribute("href", DOWNLOAD_URL);
    }
  });

  it("renders exactly one h1 with the Spanish headline, in Spanish", () => {
    render(<LandingPage locale="es" pathname="/es" />);

    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent("Tú hablas.");
    expect(headings[0]).toHaveTextContent("Yui no se pierde.");
  });

  it("renders every Download button pointing at DOWNLOAD_URL, in Spanish", () => {
    render(<LandingPage locale="es" pathname="/es" />);

    const downloadLinks = screen.getAllByRole("link", { name: /descargar yui para mac/i });
    expect(downloadLinks.length).toBeGreaterThanOrEqual(2);
    for (const link of downloadLinks) {
      expect(link).toHaveAttribute("href", DOWNLOAD_URL);
    }
  });

  it("points the nav's locale switch at the other locale's page", () => {
    render(<LandingPage locale="en" pathname="/en" />);

    const switchLink = screen.getByRole("link", { name: /switch language/i });
    expect(switchLink).toHaveAttribute("href", "/es");
    expect(within(switchLink).getByText("ES")).toBeInTheDocument();
  });
});
