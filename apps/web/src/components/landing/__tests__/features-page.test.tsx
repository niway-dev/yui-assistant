import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FeaturesPage } from "../features-page";

describe("Features", () => {
  it("renders one h1, six category anchors that resolve, and 24 capability cards", () => {
    const { container } = render(<FeaturesPage locale="en" pathname="/en/features" />);

    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const index = screen.getByRole("navigation", { name: "Feature categories" });
    const anchors = within(index).getAllByRole("link");
    expect(anchors).toHaveLength(6);
    for (const anchor of anchors) {
      const id = anchor.getAttribute("href")!.slice(1);
      expect(container.querySelector(`section#${id}`)).not.toBeNull();
    }
    expect(container.querySelectorAll(".y-feature-card")).toHaveLength(24);
  });

  it("keeps the eight FAQ answers in the document", () => {
    const { container } = render(<FeaturesPage locale="es" pathname="/es/features" />);

    expect(container.querySelectorAll("details")).toHaveLength(8);
    expect(screen.getByText(/Una captura muestra solo el contenido visible/)).toBeInTheDocument();
  });

  it("closes with the download and Home's use cases, not a link to itself", () => {
    render(<FeaturesPage locale="es" pathname="/es/features" />);

    const closing = screen.getByRole("region", { name: "Lleva a Yui a tu próxima llamada." });
    expect(
      within(closing)
        .getAllByRole("link")
        .map((a) => a.getAttribute("href")),
    ).toEqual(["https://updates.askyui.app/download/latest/yui-arm64.dmg", "/es#use-cases"]);
  });

  it("switches language without leaving Features, including from the alias", () => {
    const { unmount } = render(<FeaturesPage locale="en" pathname="/features" />);
    expect(screen.getByRole("link", { name: "Switch to Spanish" })).toHaveAttribute(
      "href",
      "/es/features",
    );
    unmount();

    render(<FeaturesPage locale="es" pathname="/es/features" />);
    expect(screen.getByRole("link", { name: "Cambiar a inglés" })).toHaveAttribute(
      "href",
      "/en/features",
    );
  });

  it("marks Features as the current page in the navigation", () => {
    render(<FeaturesPage locale="en" pathname="/en/features" />);
    const current = screen
      .getAllByRole("link", { name: "Features" })
      .filter((link) => link.getAttribute("aria-current") === "page");
    expect(current.length).toBeGreaterThan(0);
  });
});
