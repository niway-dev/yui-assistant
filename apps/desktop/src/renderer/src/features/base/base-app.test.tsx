import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { SessionSummary } from "@shared/types";
import { describe, expect, it, vi } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { BaseApp } from "./base-app";

const PROFILES = [{ name: "Alice" }, { name: "Bob" }];

const SESSIONS: SessionSummary[] = [
  {
    sessionId: "s1",
    profileSlug: "alice",
    startedAt: 1,
    endedAt: 2,
    digest: { status: "not-started", attempts: 0 },
  },
  {
    sessionId: "s2",
    profileSlug: "bob",
    startedAt: 3,
    endedAt: 4,
    digest: { status: "not-started", attempts: 0 },
  },
  {
    sessionId: "s3",
    profileSlug: "bob",
    startedAt: 5,
    endedAt: 6,
    digest: { status: "not-started", attempts: 0 },
  },
];

/**
 * The sidebar nav item for a label. Scoped to the app sidebar's own
 * `navigation` landmark by its accessible name (Settings brings a second
 * landmark, its section nav) and looked up by its label text (not accessible
 * name — a badge count shares that button and a page's own heading can
 * repeat the same label once it's open), then walked up to the `<button>`
 * it lives in.
 */
function navItemFor(label: string): HTMLElement {
  const el = within(screen.getByRole("navigation", { name: "Yui" }))
    .getByText(label)
    .closest("button");
  if (!el) throw new Error(`no <button> ancestor for nav label "${label}"`);
  return el;
}

describe("BaseApp", () => {
  it("lists every sidebar page, with badge counts on Profiles and History, and defaults to Home", async () => {
    installFakeApi({ profiles: PROFILES, sessionHistory: SESSIONS });
    renderWithProviders(<BaseApp onReplayOnboarding={() => {}} />);

    expect(navItemFor("Home")).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "Settings" })).toBeInTheDocument();
    // Shortcuts lives in Settings, not in the sidebar.
    expect(screen.queryByRole("button", { name: "Shortcuts" })).not.toBeInTheDocument();
    // The brand row shows Yui, idle, in place of the old plain dot mark.
    expect(
      screen.getByRole("navigation").querySelector('svg[data-state="idle"]'),
    ).toBeInTheDocument();

    expect(await screen.findByText("2")).toBeInTheDocument();
    expect(navItemFor("Profiles")).toHaveTextContent("2");
    expect(navItemFor("History")).toHaveTextContent("3");
  });

  it("offers Scripts between Profiles and History, counted, and opens the Scripts screen", async () => {
    const user = userEvent.setup();
    installFakeApi({
      profiles: PROFILES,
      scripts: [
        { filename: "A.md", title: "A", content: "a", revision: "r1", lastUsedAt: 1 },
        { filename: "B.md", title: "B", content: "b", revision: "r2", lastUsedAt: 2 },
        { filename: "C.md", title: "C", content: "c", revision: "r3", lastUsedAt: 3 },
        { filename: "D.md", title: "D", content: "d", revision: "r4", lastUsedAt: 4 },
      ],
    });
    renderWithProviders(<BaseApp onReplayOnboarding={() => {}} />);

    const labels = within(screen.getByRole("navigation", { name: "Yui" }))
      .getAllByRole("button")
      .map((button) => button.textContent ?? "");
    const index = (label: string) => labels.findIndex((text) => text.startsWith(label));
    expect(index("Scripts")).toBe(index("Profiles") + 1);
    expect(index("History")).toBe(index("Scripts") + 1);
    await waitFor(() => expect(navItemFor("Scripts")).toHaveTextContent("4"));

    await user.click(navItemFor("Scripts"));

    expect(navItemFor("Scripts")).toHaveAttribute("aria-current", "page");
    expect(await screen.findByTestId("scripts-page")).toHaveTextContent("Never sent to the AI.");
  });

  it("the footer shows the granted permission summary and the version line, read once", async () => {
    installFakeApi({
      version: "1.2.3",
      permissionStatus: { microphone: "granted", screen: "granted" },
    });
    renderWithProviders(<BaseApp onReplayOnboarding={() => {}} />);

    expect(await screen.findByText("Mic and screen granted")).toBeInTheDocument();
    expect(screen.getByText(/1\.2\.3/)).toBeInTheDocument();
  });

  it("the footer reports missing permissions when any kind is not granted", async () => {
    installFakeApi({ permissionStatus: { microphone: "denied", screen: "granted" } });
    renderWithProviders(<BaseApp onReplayOnboarding={() => {}} />);

    expect(await screen.findByText("Permissions missing")).toBeInTheDocument();
  });

  it("Home's 'All settings' opens Settings, the one place stored values are edited", async () => {
    const user = userEvent.setup();
    installFakeApi({ profiles: PROFILES });
    renderWithProviders(<BaseApp onReplayOnboarding={() => {}} />);

    await user.click(await screen.findByRole("button", { name: "All settings" }));

    expect(navItemFor("Settings")).toHaveAttribute("aria-current", "page");
    expect(navItemFor("Home")).not.toHaveAttribute("aria-current");
  });

  it("History lists unassigned calls with their profile, and offers no way back as a thread", async () => {
    const user = userEvent.setup();
    installFakeApi({ profiles: PROFILES, sessionHistory: SESSIONS });
    renderWithProviders(<BaseApp onReplayOnboarding={() => {}} />);

    await user.click(navItemFor("History"));
    const groups = await screen.findByRole("navigation", { name: "History" });
    expect(within(groups).getByRole("button", { name: /^Not in a thread/ })).toBeInTheDocument();
    // Both fixture calls last 1 ms: the short-call filter hides them, and says so.
    expect(await screen.findByText(/\d+ hidden/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Continue thread" })).not.toBeInTheDocument();
  });

  it("Home's 'Add a key' opens Settings on the Gemini key row, input focused", async () => {
    const user = userEvent.setup();
    Element.prototype.scrollIntoView = vi.fn();
    installFakeApi({ profiles: PROFILES, geminiHasKey: false });
    renderWithProviders(<BaseApp onReplayOnboarding={() => {}} />);

    await user.click(await screen.findByRole("button", { name: "Add a key" }));

    expect(navItemFor("Settings")).toHaveAttribute("aria-current", "page");
    await waitFor(() => expect(screen.getByLabelText("Gemini API key")).toHaveFocus());
  });

  it("the top bar names the page and carries the share chip, outside the scrolling column", async () => {
    const user = userEvent.setup();
    installFakeApi({ profiles: PROFILES });
    renderWithProviders(<BaseApp onReplayOnboarding={() => {}} />);

    const bar = screen.getByTestId("top-bar");
    expect(bar).toHaveTextContent("Start a call");
    expect(within(bar).getByTestId("share-visibility")).toHaveTextContent(
      "Hidden from screen share",
    );
    // The bar is not inside the page's scroll container.
    expect(screen.getByRole("main").contains(bar)).toBe(false);

    await user.click(navItemFor("Settings"));
    expect(bar).toHaveTextContent("Settings");
    expect(screen.getAllByTestId("share-visibility")).toHaveLength(1);
  });

  it("Home's call tiles open the Settings section each default is changed in", async () => {
    const user = userEvent.setup();
    installFakeApi({ profiles: PROFILES });
    renderWithProviders(<BaseApp onReplayOnboarding={() => {}} />);

    await user.click(await screen.findByTestId("home-tile-audio"));
    expect(navItemFor("Settings")).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("heading", { level: 1, name: "Audio and screen" })).toBeInTheDocument();
  });
});
