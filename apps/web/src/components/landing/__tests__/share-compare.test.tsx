import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VERIFIED_PROVIDERS, newestCheck } from "../capture-evidence";
import { LandingProvider } from "../copy";
import { LandingPage } from "../landing-page";
import { VerifiedApps } from "../verified-apps";

const section = () =>
  screen.getByRole("region", { name: "Share your screen. Yui stays on your side." });
const yuiOn = (side: "mine" | "theirs") =>
  section().querySelector(`.y-call[data-side="${side}"]`)?.getAttribute("data-yui");

describe("What you see · what they see", () => {
  it("is where the hero's second action leads, in each locale", () => {
    const { unmount } = render(<LandingPage locale="en" pathname="/en" />);
    expect(screen.getByRole("link", { name: "See Yui in action" })).toHaveAttribute(
      "href",
      "/en#see-it",
    );
    expect(section()).toHaveAttribute("id", "see-it");
    unmount();

    render(<LandingPage locale="es" pathname="/es" />);
    expect(screen.getByRole("link", { name: "Ver a Yui en acción" })).toHaveAttribute(
      "href",
      "/es#see-it",
    );
  });

  it("shows Yui only on your side while hidden, and on both once visible", () => {
    render(<LandingPage locale="en" pathname="/en" />);
    const modes = within(section()).getByRole("radiogroup", { name: "Yui in your screen share" });

    expect(within(modes).getByRole("radio", { name: "Hidden" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(yuiOn("mine")).toBe("true");
    expect(yuiOn("theirs")).toBe("false");
    expect(section()).toHaveTextContent("Hidden: only you see Yui.");

    fireEvent.click(within(modes).getByRole("radio", { name: "Visible" }));
    expect(yuiOn("theirs")).toBe("true");
    expect(section()).toHaveTextContent("Visible: everyone on the call sees Yui.");
    expect(section()).toHaveTextContent("Visible in screen share");
  });

  it("moves between the two modes with the arrow keys", () => {
    render(<LandingPage locale="en" pathname="/en" />);
    const modes = within(section()).getByRole("radiogroup");
    const hidden = within(modes).getByRole("radio", { name: "Hidden" });
    const visible = within(modes).getByRole("radio", { name: "Visible" });

    expect(hidden).toHaveAttribute("tabindex", "0");
    expect(visible).toHaveAttribute("tabindex", "-1");
    hidden.focus();
    fireEvent.keyDown(hidden, { key: "ArrowRight" });
    expect(visible).toHaveAttribute("aria-checked", "true");
    expect(visible).toHaveFocus();
  });

  it("moves the split with the keyboard and clips your side to it", () => {
    render(<LandingPage locale="en" pathname="/en" />);
    const slider = within(section()).getByRole("slider", { name: "Compare your view with theirs" });
    const mine = () => section().querySelector<HTMLElement>(".y-compare-mine");

    expect(slider).toHaveAttribute("aria-valuenow", "50");
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(slider).toHaveAttribute("aria-valuenow", "54");
    fireEvent.keyDown(slider, { key: "ArrowLeft", shiftKey: true });
    expect(slider).toHaveAttribute("aria-valuenow", "44");
    expect(mine()?.style.clipPath).toBe("inset(0 56% 0 0)");
    fireEvent.keyDown(slider, { key: "Home" });
    expect(slider).toHaveAttribute("aria-valuenow", "4");
    fireEvent.keyDown(slider, { key: "End" });
    expect(slider).toHaveAttribute("aria-valuenow", "96");
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(slider).toHaveAttribute("aria-valuenow", "96");
  });

  // Reads whatever the evidence file holds, so a new row never breaks it.
  it("lists the apps the evidence file verifies, dated by the newest run", () => {
    render(<LandingPage locale="en" pathname="/en" />);
    const newest = newestCheck(VERIFIED_PROVIDERS);
    if (newest === null) {
      expect(section()).not.toHaveTextContent("We checked Yui stays hidden on these");
      return;
    }

    const date = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(
      new Date(`${newest}T00:00:00Z`),
    );
    expect(section()).toHaveTextContent("We checked Yui stays hidden on these");
    expect(section()).toHaveTextContent(`Checked ${date}`);
    const cards = within(section())
      .getAllByRole("listitem")
      .filter((li) => li.querySelector(".y-verified-card"));
    expect(cards.map((c) => c.querySelector(".y-verified-name")?.textContent)).toEqual(
      VERIFIED_PROVIDERS.map((p) => p.provider),
    );
    VERIFIED_PROVIDERS.forEach((p, i) => {
      expect(cards[i]).toHaveTextContent(`Verified on ${p.os}`);
      expect(within(cards[i]).queryAllByRole("link")).toHaveLength(p.recording ? 1 : 0);
    });
  });
});

describe("Verified apps", () => {
  it("links a provider to its recorded test on YouTube", () => {
    render(
      <LandingProvider locale="en">
        <VerifiedApps
          providers={[
            {
              provider: "Zoom",
              date: "2026-10-25",
              os: "macOS 26",
              recording: "https://youtu.be/x",
            },
          ]}
        />
      </LandingProvider>,
    );

    const link = screen.getByRole("link", { name: "Watch the Zoom test on YouTube" });
    expect(link).toHaveAttribute("href", "https://youtu.be/x");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveTextContent("Watch the test");
  });

  it("renders nothing when no provider is verified", () => {
    const { container } = render(
      <LandingProvider locale="es">
        <VerifiedApps providers={[]} />
      </LandingProvider>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe("Four beats, every call", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const beats = () => screen.getByRole("list", { name: "Four beats, every call." });
  const panel = () => screen.getByRole("figure", { name: /Yui listening, asked, answering/ });
  const current = () =>
    within(beats())
      .getAllByRole("button")
      .find((b) => b.getAttribute("aria-current") === "step")?.textContent;

  it("starts on the first beat and shows the one you choose", () => {
    render(<LandingPage locale="en" pathname="/en" />);
    expect(current()).toBe("1Yui listens");
    expect(panel()).toHaveTextContent("Listening");

    fireEvent.click(within(beats()).getByRole("button", { name: /Show your screen/ }));
    expect(current()).toBe("4Show your screen");
    expect(panel()).toHaveTextContent("Screenshot sent");
    expect(panel()).toHaveTextContent("The SMB bar is about double the rest.");
  });

  it("plays through the four beats once when it comes into view, then stops", () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(private readonly cb: (e: { isIntersecting: boolean }[]) => void) {}
        observe() {
          this.cb([{ isIntersecting: true }]);
        }
        disconnect() {}
      },
    );
    render(<LandingPage locale="en" pathname="/en" />);

    act(() => vi.advanceTimersByTime(3800));
    expect(current()).toBe("2You ask");
    act(() => vi.advanceTimersByTime(3800));
    expect(current()).toBe("3Yui answers");
    expect(panel()).toHaveTextContent("No, the rate holds.");
    act(() => vi.advanceTimersByTime(3800 * 3));
    expect(current()).toBe("4Show your screen");
    act(() => vi.advanceTimersByTime(3800 * 3));
    expect(current()).toBe("4Show your screen");
  });
});
