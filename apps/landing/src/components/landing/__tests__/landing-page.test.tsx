import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LocalizedClosingCta } from "../closing-cta";
import { CoreFeatures, Hero, HowItWorks, YourData } from "../landing-page";
import { SiteShell } from "../site-shell";
import { UseCases } from "../use-cases";
import type { Locale } from "@/lib/i18n";

/** The same sections, in the same order, as `src/components/HomePage.astro`. */
function LandingPage({ locale, pathname }: { locale: Locale; pathname: string }) {
  return (
    <SiteShell locale={locale} page="home" pathname={pathname}>
      <Hero locale={locale} />
      <UseCases locale={locale} />
      <CoreFeatures locale={locale} />
      <HowItWorks locale={locale} />
      <YourData locale={locale} />
      <LocalizedClosingCta locale={locale} page="home" />
    </SiteShell>
  );
}

describe("Home", () => {
  it("renders one h1 in each locale", () => {
    const { unmount } = render(<LandingPage locale="en" pathname="/en" />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Find the words.");
    unmount();

    render(<LandingPage locale="es" pathname="/es" />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Encuentra qué decir.");
  });

  it("never labels a link as a download while no verified build exists", () => {
    render(<LandingPage locale="en" pathname="/en" />);

    expect(screen.queryByRole("link", { name: /download/i })).toBeNull();
    for (const link of screen.getAllByRole("link", { name: "See how Yui works" })) {
      expect(link).toHaveAttribute("href", "/en#use-cases");
    }
    // Closing CTA: features first, use cases second, never a self-link.
    const closing = screen.getByRole("region", { name: "Meet Yui before your next call." });
    const actions = within(closing).getAllByRole("link");
    expect(actions.map((a) => a.getAttribute("href"))).toEqual(["/en/features", "/en#use-cases"]);
    expect(closing).toHaveTextContent("A public download is not available yet.");
  });

  it("offers a way into the account from the nav in each locale", () => {
    const { unmount } = render(<LandingPage locale="en" pathname="/en" />);
    const header = within(screen.getByRole("banner"));
    expect(header.getAllByRole("link", { name: "Sign in" })[0]).toHaveAttribute(
      "href",
      "https://dashboard.askyui.app/login",
    );
    expect(header.getAllByRole("link", { name: "Create account" })[0]).toHaveAttribute(
      "href",
      "https://dashboard.askyui.app/login?mode=signup",
    );
    unmount();
    render(<LandingPage locale="es" pathname="/es" />);
    expect(screen.getAllByRole("link", { name: "Iniciar sesión" })[0]).toHaveAttribute(
      "href",
      "https://dashboard.askyui.app/login",
    );
  });

  it("points Spanish destinations at Spanish pages", () => {
    render(<LandingPage locale="es" pathname="/es" />);

    expect(screen.getAllByRole("link", { name: "Ver cómo funciona" })[0]).toHaveAttribute(
      "href",
      "/es#use-cases",
    );
    expect(
      screen.getAllByRole("link", { name: "Explorar todas las funciones" })[0],
    ).toHaveAttribute("href", "/es/features");
  });

  it("switches language to the same page", () => {
    render(<LandingPage locale="en" pathname="/" />);
    expect(screen.getByRole("link", { name: "Switch to Spanish" })).toHaveAttribute("href", "/es");
  });
});

describe("Use-case selector", () => {
  const tabs = () => screen.getAllByRole("tab");

  it("names all four scenarios and selects interviews by default", () => {
    render(<LandingPage locale="en" pathname="/en" />);

    expect(tabs().map((t) => t.textContent)).toEqual([
      "Interviews",
      "Team meetings",
      "Clients & sales",
      "Your screen",
    ]);
    expect(tabs()[0]).toHaveAttribute("aria-selected", "true");
    const panel = screen.getByRole("tabpanel");
    expect(panel).toHaveAttribute("aria-labelledby", tabs()[0].id);
    expect(within(panel).getByText("Illustrative example")).toBeInTheDocument();
    expect(within(panel).getByRole("link", { name: /Explore answer assistance/ })).toHaveAttribute(
      "href",
      "/en/features#answers",
    );
  });

  it("changes the panel on click without moving focus into it", () => {
    render(<LandingPage locale="en" pathname="/en" />);

    fireEvent.click(tabs()[3]);
    expect(tabs()[3]).toHaveAttribute("aria-selected", "true");
    expect(tabs()[0]).toHaveAttribute("aria-selected", "false");
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByRole("table")).toBeInTheDocument();
    expect(panel).toHaveTextContent("Screen analysis requires an image-capable model.");
  });

  it("supports arrow keys, Home and End with a roving tab stop", () => {
    render(<LandingPage locale="en" pathname="/en" />);
    const list = screen.getByRole("tablist", { name: "Choose a use case" });

    tabs()[0].focus();
    fireEvent.keyDown(list, { key: "ArrowRight" });
    expect(tabs()[1]).toHaveAttribute("aria-selected", "true");
    expect(tabs()[1]).toHaveFocus();
    expect(tabs().map((t) => t.tabIndex)).toEqual([-1, 0, -1, -1]);

    fireEvent.keyDown(list, { key: "End" });
    expect(tabs()[3]).toHaveFocus();
    fireEvent.keyDown(list, { key: "ArrowRight" });
    expect(tabs()[0]).toHaveFocus();
    fireEvent.keyDown(list, { key: "ArrowLeft" });
    expect(tabs()[3]).toHaveFocus();
    fireEvent.keyDown(list, { key: "Home" });
    expect(tabs()[0]).toHaveAttribute("aria-selected", "true");
  });
});

describe("Mobile menu markup", () => {
  it("renders the panel closed, for site-nav.ts to open", () => {
    const { container } = render(<LandingPage locale="en" pathname="/en" />);
    const button = container.querySelector("[data-menu-toggle]");
    const panel = container.querySelector("[data-menu-panel]");

    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button).toHaveAttribute("aria-controls", panel?.id);
    expect(panel).toHaveAttribute("hidden");
  });
});
