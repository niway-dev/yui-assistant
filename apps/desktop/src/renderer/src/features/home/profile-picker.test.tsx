import { DEFAULT_GEMINI_MODEL_ID } from "@invisible-assistant/overlay-core/reasoning-selection";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import type { SessionSummary } from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { DEFAULT_SETTINGS, renderWithProviders } from "@renderer/test/render";
import { HomePage } from "./home-page";

const t = messages.en.home;
const MINUTE = 60_000;

function renderHome() {
  const onOpenProfiles = vi.fn();
  renderWithProviders(
    <HomePage
      onOpenSettings={vi.fn()}
      onOpenHistory={vi.fn()}
      onOpenProfiles={onOpenProfiles}
      onOpenSetup={vi.fn()}
    />,
    DEFAULT_SETTINGS,
    false,
  );
  return { onOpenProfiles };
}

/** A finished session for the given profile slug, started `daysAgo` before a fixed day. */
function session(profileSlug: string, daysAgo: number): SessionSummary {
  const startedAt = Date.UTC(2026, 8, 20, 12) - daysAgo * 24 * 60 * MINUTE;
  return {
    sessionId: `${profileSlug}-${daysAgo}`,
    profileSlug,
    startedAt,
    endedAt: startedAt + 30 * MINUTE,
    digest: { status: "complete", attempts: 1 },
  };
}

const names = (...list: string[]) => list.map((name) => ({ name }));

describe("Home profile picker", () => {
  describe("no profiles (design 3f)", () => {
    it("says to start the first call, offers a quick call and starts it on the reserved profile", async () => {
      const user = userEvent.setup();
      const state = installFakeApi();
      renderHome();

      expect(
        await screen.findByRole("heading", { name: "Start your first call." }),
      ).toBeInTheDocument();
      expect(screen.getByText(t.descriptionFirst)).toBeInTheDocument();
      expect(screen.getByText(t.quickCallEmpty)).toBeInTheDocument();

      const start = screen.getByRole("button", { name: "Start quick call" });
      expect(start).toBeEnabled();
      await user.click(start);

      await waitFor(() => expect(state.sessionStarts).toHaveLength(1));
      expect(state.sessionStarts[0]?.profileSlug).toBe("quick-call");
    });

    it("'Create your first profile' opens Profiles on its create form", async () => {
      const user = userEvent.setup();
      installFakeApi();
      const { onOpenProfiles } = renderHome();

      await user.click(await screen.findByRole("button", { name: "Create your first profile" }));

      expect(onOpenProfiles).toHaveBeenCalledWith({ create: true });
    });

    it("does not flash the empty copy before the profile list has loaded", () => {
      installFakeApi({ profiles: names("Acme") });
      renderHome();

      expect(screen.queryByRole("heading", { name: "Start your first call." })).toBeNull();
      expect(screen.queryByRole("button", { name: "Create your first profile" })).toBeNull();
    });
  });

  describe("one to three profiles (design 3g)", () => {
    it("shows cards, a quick call card and a New profile card that fills the row", async () => {
      const user = userEvent.setup();
      installFakeApi({ profiles: names("Acme") });
      const { onOpenProfiles } = renderHome();

      expect(await screen.findByRole("heading", { name: "Who are you meeting?" })).toBeVisible();
      const picker = await screen.findByRole("group", { name: t.profilesPicker });
      await waitFor(() =>
        expect(within(picker).getByRole("button", { name: /^Acme/ })).toHaveAttribute(
          "aria-pressed",
          "true",
        ),
      );
      expect(within(picker).getByRole("button", { name: /^Quick call/ })).toBeVisible();

      // 4 columns - (1 profile + the quick call) = the New card spans 2.
      const newCard = within(picker).getByRole("button", { name: /^New profile/ });
      expect(newCard.style.gridColumn).toBe("span 2");

      await user.click(newCard);
      expect(onOpenProfiles).toHaveBeenCalledWith({ create: true });
    });

    it("has no New profile card once three profiles fill the row with the quick call", async () => {
      installFakeApi({ profiles: names("Acme", "Beta", "Gamma") });
      renderHome();

      const picker = await screen.findByRole("group", { name: t.profilesPicker });
      expect(within(picker).queryByRole("button", { name: /^New profile/ })).toBeNull();
      expect(within(picker).getAllByRole("button")).toHaveLength(4);
    });

    it("selecting the quick call card starts with the reserved profile, and a profile card goes back", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ profiles: names("Acme") });
      renderHome();

      const picker = await screen.findByRole("group", { name: t.profilesPicker });
      await user.click(within(picker).getByRole("button", { name: /^Quick call/ }));
      expect(screen.getByRole("button", { name: "Start quick call" })).toBeEnabled();
      await user.click(within(picker).getByRole("button", { name: /^Acme/ }));
      await user.click(screen.getByRole("button", { name: "Start session" }));

      await waitFor(() => expect(state.sessionStarts).toHaveLength(1));
      expect(state.sessionStarts[0]?.profileSlug).toBe("acme");
    });

    it("never lists the reserved quick-call profile as a profile", async () => {
      installFakeApi({ profiles: names("Acme", "Quick call") });
      renderHome();

      const picker = await screen.findByRole("group", { name: t.profilesPicker });
      // One profile card (Acme) + the quick call card + New: not two Quick calls.
      expect(within(picker).getAllByRole("button", { name: /^Quick call/ })).toHaveLength(1);
      expect(within(picker).getAllByRole("button")).toHaveLength(3);
    });
  });

  describe("more than three profiles (design 3h)", () => {
    const FIVE = names("Alpha", "Bravo", "Charlie", "Delta", "Echo");

    it("is a list with a count, the quick call row first and the most recently used profile next", async () => {
      installFakeApi({
        profiles: FIVE,
        sessionHistory: [session("delta", 1), session("bravo", 3), session("delta", 9)],
      });
      renderHome();

      const picker = await screen.findByRole("group", { name: t.profilesPicker });
      expect(within(picker).getByText("5 profiles · recent first")).toBeVisible();

      const rows = within(picker)
        .getAllByRole("button")
        .map((row) => row.textContent ?? "");
      expect(rows[0]).toMatch(/^Quick call/);
      expect(rows[0]).toContain(t.quickCallRow);
      // delta (1 day ago) > bravo (3 days ago) > never used, in name order.
      expect(rows[1]).toMatch(/^Delta/);
      expect(rows[2]).toMatch(/^Bravo/);
      expect(rows[3]).toMatch(/^Alpha/);
      expect(rows[4]).toMatch(/^Charlie/);
      expect(rows[5]).toMatch(/^Echo/);
      expect(rows[1]).toContain("Last call Sep 19");
    });

    it("highlights the selected row and moves the selection on click", async () => {
      const user = userEvent.setup();
      installFakeApi({ profiles: FIVE });
      renderHome();

      const picker = await screen.findByRole("group", { name: t.profilesPicker });
      // The draft resolves its default (the first profile) a beat after the list shows.
      await waitFor(() =>
        expect(within(picker).getByRole("button", { name: /^Alpha/ })).toHaveAttribute(
          "aria-pressed",
          "true",
        ),
      );
      await user.click(within(picker).getByRole("button", { name: /^Charlie/ }));
      expect(within(picker).getByRole("button", { name: /^Charlie/ })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(within(picker).getByRole("button", { name: /^Alpha/ })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
    });

    it("filters by name, case-insensitively, and hides the quick call row while searching", async () => {
      const user = userEvent.setup();
      installFakeApi({ profiles: FIVE });
      renderHome();

      await user.type(await screen.findByRole("searchbox", { name: t.searchProfiles }), "CHAR");

      const picker = screen.getByRole("group", { name: t.profilesPicker });
      expect(within(picker).getAllByRole("button")).toHaveLength(1);
      expect(within(picker).getByRole("button", { name: /^Charlie/ })).toBeVisible();
    });

    it("filters by kind: 'confidential' finds the confidential profiles", async () => {
      const user = userEvent.setup();
      installFakeApi({
        profiles: [
          { name: "Alpha" },
          { name: "Bravo", confidential: true },
          { name: "Charlie" },
          { name: "Delta" },
        ],
      });
      renderHome();

      await user.type(await screen.findByRole("searchbox", { name: t.searchProfiles }), "confid");

      const picker = screen.getByRole("group", { name: t.profilesPicker });
      expect(within(picker).getAllByRole("button")).toHaveLength(1);
      expect(within(picker).getByRole("button", { name: /^Bravo/ })).toBeVisible();
    });

    it("says so when nothing matches", async () => {
      const user = userEvent.setup();
      installFakeApi({ profiles: FIVE });
      renderHome();

      await user.type(await screen.findByRole("searchbox", { name: t.searchProfiles }), "zzz");

      expect(screen.getByText(t.noProfileMatch)).toBeVisible();
      expect(screen.queryByRole("button", { name: /^Alpha/ })).toBeNull();
    });

    it("starts a quick call from the list's first row", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ profiles: FIVE });
      renderHome();

      const picker = await screen.findByRole("group", { name: t.profilesPicker });
      await user.click(within(picker).getByRole("button", { name: /^Quick call/ }));
      await user.click(screen.getByRole("button", { name: "Start quick call" }));

      await waitFor(() => expect(state.sessionStarts).toHaveLength(1));
      expect(state.sessionStarts[0]?.profileSlug).toBe("quick-call");
    });

    it("keeps confidential handling: answers stay on this Mac for a confidential selection, back to the default for the quick call", async () => {
      const user = userEvent.setup();
      installFakeApi({
        profiles: [
          { name: "Alpha", confidential: true },
          { name: "Bravo" },
          { name: "Charlie" },
          { name: "Delta" },
        ],
      });
      renderHome();

      expect(await screen.findByText(t.profileAnswersLocal)).toBeInTheDocument();

      const picker = screen.getByRole("group", { name: t.profilesPicker });
      await user.click(within(picker).getByRole("button", { name: /^Quick call/ }));
      expect(screen.queryByText(t.profileAnswersLocal)).not.toBeInTheDocument();
      expect(
        screen.getByText(`Answers in cloud · ${t.answerGemini} · ${DEFAULT_GEMINI_MODEL_ID}`),
      ).toBeInTheDocument();
    });
  });
});
