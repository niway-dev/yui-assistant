import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { SessionSummary } from "@shared/types";
import { describe, expect, it, vi } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { DEFAULT_SETTINGS, renderWithProviders } from "@renderer/test/render";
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
    expect(screen.getByRole("button", { name: "Shortcuts" })).toBeInTheDocument();
    // The brand row shows Yui, idle, in place of the old plain dot mark.
    expect(
      screen.getByRole("navigation").querySelector('svg[data-state="idle"]'),
    ).toBeInTheDocument();

    expect(await screen.findByText("2")).toBeInTheDocument();
    expect(navItemFor("Profiles")).toHaveTextContent("2");
    expect(navItemFor("History")).toHaveTextContent("3");
  });

  it("clicking Shortcuts renders the shortcuts section's heading", async () => {
    const user = userEvent.setup();
    installFakeApi();
    renderWithProviders(<BaseApp onReplayOnboarding={() => {}} />);

    await user.click(navItemFor("Shortcuts"));

    expect(await screen.findByRole("heading", { name: "Shortcuts" })).toBeInTheDocument();
    expect(navItemFor("Shortcuts")).toHaveAttribute("aria-current", "page");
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

  it("the Defaults block states where the transcript and answers run, from the saved settings", async () => {
    installFakeApi({});
    renderWithProviders(<BaseApp onReplayOnboarding={() => {}} />, {
      ...DEFAULT_SETTINGS,
      transcriptionMode: "gemini-live",
      reasoningMode: "local-llama",
    });

    const nav = screen.getByRole("navigation", { name: "Yui" });
    expect(within(nav).getByText("Defaults")).toBeInTheDocument();
    expect(within(nav).getByText("Transcript in cloud")).toBeInTheDocument();
    expect(within(nav).getByText("Answers on this Mac")).toBeInTheDocument();
    expect(within(nav).getByText("History and notes are stored on this Mac.")).toBeInTheDocument();
  });

  it("the footer reports missing permissions when any kind is not granted", async () => {
    installFakeApi({ permissionStatus: { microphone: "denied", screen: "granted" } });
    renderWithProviders(<BaseApp onReplayOnboarding={() => {}} />);

    expect(await screen.findByText("Permissions missing")).toBeInTheDocument();
  });

  it("Home's 'Change in Settings' opens Settings, the one place stored values are edited", async () => {
    const user = userEvent.setup();
    installFakeApi({ profiles: PROFILES });
    renderWithProviders(<BaseApp onReplayOnboarding={() => {}} />);

    await user.click(await screen.findByRole("button", { name: "Change in Settings" }));

    expect(navItemFor("Settings")).toHaveAttribute("aria-current", "page");
    expect(navItemFor("Home")).not.toHaveAttribute("aria-current");
  });

  it("History puts calls stored before threads under Not in a thread, never grouped by profile", async () => {
    const user = userEvent.setup();
    installFakeApi({ profiles: PROFILES, sessionHistory: SESSIONS });
    renderWithProviders(<BaseApp onReplayOnboarding={() => {}} />);

    await user.click(navItemFor("History"));
    const groups = await screen.findByRole("navigation", { name: "History" });
    expect(
      within(groups).getByRole("button", {
        name: new RegExp(`^Not in a thread\\s*${SESSIONS.length}`),
      }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(within(groups).queryByRole("button", { name: /^Alice/ })).not.toBeInTheDocument();
  });

  it("Continue thread in History opens Home with that thread and its default help", async () => {
    const user = userEvent.setup();
    installFakeApi({
      profiles: PROFILES,
      sessionHistory: SESSIONS,
      meetingThreads: [
        {
          id: "t-acme",
          name: "Acme renewal",
          defaultProfileSlug: "alice",
          preparation: "",
          commitments: [],
          decisions: [],
          proposals: [],
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    });
    renderWithProviders(<BaseApp onReplayOnboarding={() => {}} />);

    await user.click(navItemFor("History"));
    await user.click(await screen.findByRole("button", { name: "Continue thread" }));

    expect(navItemFor("Home")).toHaveAttribute("aria-current", "page");
    await waitFor(() => expect(screen.getByLabelText("Thread")).toHaveValue("t-acme"));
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
});
