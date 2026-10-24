import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CONTINUE_SUGGEST_WINDOW_MS,
  MAX_CALL_AUDIO_MS,
  type CallAudioManifest,
  type SessionSummary,
} from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { DEFAULT_SETTINGS, renderWithProviders } from "@renderer/test/render";
import { lastEndedCall } from "./continue-suggestion";
import { HomePage } from "./home-page";

/** `deriveProfileSlug("Acme — renewal call")`, as the fake seeds it. */
const ACME = "acme-renewal-call";

function call(over: Partial<SessionSummary>): SessionSummary {
  return {
    sessionId: "c1",
    profileSlug: ACME,
    startedAt: Date.now() - 60 * 60_000,
    endedAt: Date.now() - 14 * 60_000,
    digest: { status: "complete", attempts: 1 },
    ...over,
  };
}

function renderHome(captureVisible = false) {
  renderWithProviders(
    <HomePage
      onOpenSettings={vi.fn()}
      onOpenHistory={vi.fn()}
      onOpenProfiles={vi.fn()}
      onOpenSetup={vi.fn()}
    />,
    DEFAULT_SETTINGS,
    captureVisible,
  );
}

afterEach(() => vi.restoreAllMocks());

describe("lastEndedCall", () => {
  it("picks the call that ended last, not the one that started last, and skips one still open", () => {
    const resumedEarlier = call({ sessionId: "a", startedAt: 1, endedAt: 900 });
    const startedLater = call({ sessionId: "b", startedAt: 500, endedAt: 600 });
    const open = call({ sessionId: "c", startedAt: 1_000, endedAt: null });
    expect(lastEndedCall([open, startedLater, resumedEarlier])?.sessionId).toBe("a");
    expect(lastEndedCall([open])).toBeNull();
  });
});

describe("Home's Continue suggestion (ADR-0083)", () => {
  it("offers to continue the call that ended 14 min ago, naming its profile, beside Start", async () => {
    installFakeApi({
      profiles: [{ name: "Acme — renewal call" }, { name: "Standup" }],
      sessionHistory: [call({})],
    });
    renderHome();

    const button = await screen.findByTestId("home-continue");
    expect(button).toHaveTextContent("Continue Acme — renewal call?");
    expect(button).toHaveTextContent("Ended 14 min ago");
    expect(screen.getByRole("button", { name: "Start session" })).toBeInTheDocument();
  });

  it("continues that call and selects its profile when clicked", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      profiles: [{ name: "Standup" }, { name: "Acme — renewal call" }],
      sessionHistory: [call({})],
    });
    renderHome();

    await user.click(await screen.findByTestId("home-continue"));

    await waitFor(() => expect(state.sessionContinueCalls).toEqual(["c1"]));
    expect(state.currentSession).toMatchObject({ sessionId: "c1", partIndex: 1 });
    expect(state.sessionStarts).toEqual([]);
  });

  it("says a refusal inline instead of starting anything", async () => {
    const user = userEvent.setup();
    installFakeApi({
      profiles: [{ name: "Acme — renewal call" }],
      sessionHistory: [call({})],
      continueResult: { ok: false, reason: "max-parts" },
    });
    renderHome();

    await user.click(await screen.findByTestId("home-continue"));

    expect(
      await screen.findByText(
        "This call already has 10 parts. Start a new call with this profile instead.",
      ),
    ).toBeInTheDocument();
  });

  it("asks the visible-in-share question first, like Start, and continues on Start visible", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      profiles: [{ name: "Acme — renewal call" }],
      sessionHistory: [call({})],
      captureVisible: true,
    });
    renderHome(true);

    await user.click(await screen.findByTestId("home-continue"));
    expect(state.sessionContinueCalls).toEqual([]);
    await user.click(await screen.findByRole("button", { name: "Start visible" }));

    await waitFor(() => expect(state.sessionContinueCalls).toEqual(["c1"]));
  });

  it("offers nothing once the call ended more than 2 h ago", async () => {
    installFakeApi({
      profiles: [{ name: "Acme — renewal call" }],
      sessionHistory: [call({ endedAt: Date.now() - CONTINUE_SUGGEST_WINDOW_MS - 60_000 })],
    });
    renderHome();

    await screen.findByRole("button", { name: /^Acme — renewal call/ });
    expect(screen.queryByTestId("home-continue")).not.toBeInTheDocument();
  });

  it("offers nothing for a call that already holds 8 h of audio, which main would refuse", async () => {
    const manifest = {
      version: 1,
      status: "complete",
      parts: [{ index: 0, durationMs: MAX_CALL_AUDIO_MS, tracks: [] }],
    } as unknown as CallAudioManifest;
    installFakeApi({
      profiles: [{ name: "Acme — renewal call" }],
      sessionHistory: [call({})],
      callAudioManifests: { c1: manifest },
    });
    renderHome();

    await screen.findByRole("button", { name: /^Acme — renewal call/ });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByTestId("home-continue")).not.toBeInTheDocument();
  });
});
