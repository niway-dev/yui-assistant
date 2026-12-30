import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { LandingPage } from "../landing-page";

const DMG = "https://updates.askyui.app/download/latest/yui-arm64.dmg";
const config = vi.hoisted(() => ({ downloadUrl: null as string | null }));
vi.mock("@/config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/config")>();
  config.downloadUrl = actual.DOWNLOAD_URL;
  return {
    ...actual,
    get DOWNLOAD_URL() {
      return config.downloadUrl;
    },
  };
});

describe("Home", () => {
  it("renders one h1 in each locale", () => {
    const { unmount } = render(<LandingPage locale="en" pathname="/en" />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("In the moment?");
    unmount();

    render(<LandingPage locale="es" pathname="/es" />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("¿En el momento?");
  });

  it("offers the verified installer from the nav, the hero and the closing section", () => {
    render(<LandingPage locale="en" pathname="/en" />);

    const downloads = screen.getAllByRole("link", { name: /Download for Mac/ });
    expect(downloads.length).toBeGreaterThanOrEqual(3);
    for (const link of downloads) expect(link).toHaveAttribute("href", DMG);
    const closing = screen.getByRole("region", { name: "Bring Yui to your next call." });
    expect(closing).toHaveTextContent("macOS 13 or later");
  });

  it("never says an account is required, in either locale", () => {
    const { container, unmount } = render(<LandingPage locale="en" pathname="/en" />);
    expect(container).toHaveTextContent("macOS 13 or later");
    expect(container).not.toHaveTextContent(/account is required/i);
    unmount();

    const spanish = render(<LandingPage locale="es" pathname="/es" />);
    expect(spanish.container).toHaveTextContent("macOS 13 o posterior");
    expect(spanish.container).not.toHaveTextContent(/necesitas una cuenta/i);
  });

  it("never labels a link as a download while no verified build exists", () => {
    const shipped = config.downloadUrl;
    config.downloadUrl = null;
    onTestFinished(() => {
      config.downloadUrl = shipped;
    });
    render(<LandingPage locale="en" pathname="/en" />);

    expect(screen.queryByRole("link", { name: /download/i })).toBeNull();
    for (const link of screen.getAllByRole("link", { name: "See how Yui works" })) {
      expect(link).toHaveAttribute("href", "/en#use-cases");
    }
    const closing = screen.getByRole("region", { name: "Ready when you are." });
    const actions = within(closing).getAllByRole("link");
    expect(actions.map((a) => a.getAttribute("href"))).toEqual([
      "/login?mode=signup",
      "/en#how-it-works",
    ]);
    expect(closing).toHaveTextContent("A public download is not available yet.");
  });

  it("offers a way into the account from the nav in each locale", () => {
    const { unmount } = render(<LandingPage locale="en" pathname="/en" />);
    const header = within(screen.getByRole("banner"));
    expect(header.getAllByRole("link", { name: "Sign in" })[0]).toHaveAttribute("href", "/login");
    expect(header.getAllByRole("link", { name: "Create account" })[0]).toHaveAttribute(
      "href",
      "/login?mode=signup",
    );
    unmount();
    render(<LandingPage locale="es" pathname="/es" />);
    expect(screen.getAllByRole("link", { name: "Iniciar sesión" })[0]).toHaveAttribute(
      "href",
      "/login",
    );
  });

  it("points Spanish destinations at Spanish pages", () => {
    render(<LandingPage locale="es" pathname="/es" />);

    expect(screen.getAllByRole("link", { name: "Explorar los casos de uso" })[0]).toHaveAttribute(
      "href",
      "/es#use-cases",
    );
    expect(screen.getAllByRole("link", { name: "Precios" })[0]).toHaveAttribute(
      "href",
      "/es#pricing",
    );
  });

  it("switches language to the same page", () => {
    render(<LandingPage locale="en" pathname="/" />);
    expect(screen.getByRole("link", { name: "Switch to Spanish" })).toHaveAttribute("href", "/es");
  });
});

describe("Pricing", () => {
  it("shows Local and bring-your-own AI free during early access and Cloud with no price yet", () => {
    render(<LandingPage locale="en" pathname="/en" />);
    const pricing = screen.getByRole("region", { name: "Simple pricing." });
    const plans = within(pricing).getAllByRole("heading", { level: 3 });

    expect(plans.map((h) => h.textContent)).toEqual(["Local", "Yui Cloud", "Bring your own AI"]);
    expect(pricing).toHaveTextContent("Free during early access.");
    expect(pricing).toHaveTextContent("A paid Yui license is planned");
    expect(within(pricing).getAllByText("Early access")).toHaveLength(2);
    expect(pricing).toHaveTextContent("Yui Cloud is not available yet");
    // No price or allowance is published for anything until one is approved.
    expect(pricing).not.toHaveTextContent("$");
    expect(pricing).not.toHaveTextContent(/questions/i);
    // No checkout exists: every plan leads to account creation.
    for (const link of within(pricing).getAllByRole("link")) {
      expect(link).toHaveAttribute("href", "/login?mode=signup");
    }
  });
});

describe("Hero example", () => {
  afterEach(() => vi.useRealTimers());

  it("plays listening → thinking → answered once, and replays on request", () => {
    vi.useFakeTimers();
    render(<LandingPage locale="en" pathname="/en" />);
    const demo = screen.getByRole("figure", { name: /Yui answers a pricing question/ });

    expect(demo).toHaveTextContent("Listening");
    expect(demo).not.toHaveTextContent("Keep $34 per seat");
    act(() => vi.advanceTimersByTime(1400));
    expect(demo).toHaveTextContent("Thinking");
    act(() => vi.advanceTimersByTime(1800));
    expect(demo).toHaveTextContent("Found in pricing.md");
    expect(demo).toHaveTextContent("Keep $34 per seat");

    fireEvent.click(within(demo).getByRole("button", { name: "Replay the example" }));
    expect(demo).toHaveTextContent("Listening");
  });
});

describe("Use-case selector", () => {
  const tabs = () => screen.getAllByRole("tab");

  it("names all four scenarios and selects meetings by default", () => {
    render(<LandingPage locale="en" pathname="/en" />);

    expect(tabs().map((t) => t.textContent)).toEqual([
      "Team meetings",
      "Interviews",
      "Clients & sales",
      "Your screen",
    ]);
    expect(tabs()[0]).toHaveAttribute("aria-selected", "true");
    const panel = screen.getByRole("tabpanel");
    expect(panel).toHaveAttribute("aria-labelledby", tabs()[0].id);
    expect(within(panel).getByText("Illustrative example")).toBeInTheDocument();
    expect(within(panel).getByRole("link", { name: /Explore conversation tools/ })).toHaveAttribute(
      "href",
      "/en/features#conversation",
    );
  });

  it("changes the panel on click without moving focus into it", () => {
    render(<LandingPage locale="en" pathname="/en" />);

    fireEvent.click(tabs()[3]);
    expect(tabs()[3]).toHaveAttribute("aria-selected", "true");
    expect(tabs()[0]).toHaveAttribute("aria-selected", "false");
    const panel = screen.getByRole("tabpanel");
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
