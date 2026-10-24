import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionSummary } from "@shared/types";
import { useSetupHandoff } from "@renderer/features/onboarding/setup-handoff";
import { renderWithProviders } from "@renderer/test/render";
import { installFakeApi } from "@renderer/test/fake-api";
import { ProfilesPage } from "./profiles-page";

// The editor has its own tests (profile-editor.test.tsx); here it is a probe
// that shows which profile the page selected and what it was handed.
vi.mock("./profile-editor", () => ({
  ProfileEditor: (props: {
    slug: string;
    usage: { calls: number; lastAt: number | null } | null;
    onDeleted: () => void;
    onDuplicated: (slug: string) => void;
    onStartCall: (slug: string) => void;
    onSaved?: () => void;
  }) => (
    <div data-testid="editor">
      <span data-testid="editor-slug">{props.slug}</span>
      <span data-testid="editor-usage">{props.usage ? props.usage.calls : "none"}</span>
      <button type="button" onClick={() => props.onStartCall(props.slug)}>
        probe start call
      </button>
      <button type="button" onClick={props.onDeleted}>
        probe deleted
      </button>
      <button type="button" onClick={() => props.onDuplicated("standup")}>
        probe duplicated
      </button>
      <button type="button" onClick={() => props.onSaved?.()}>
        probe saved
      </button>
    </div>
  ),
}));

function session(id: string, profileSlug: string, startedAt: number): SessionSummary {
  return {
    sessionId: id,
    profileSlug,
    startedAt,
    endedAt: startedAt + 600_000,
    digest: { status: "complete", attempts: 1, completedAt: startedAt + 700_000 },
  };
}

const SESSIONS = [
  session("s1", "interview", 1_700_000_000_000),
  session("s2", "interview", 1_700_900_000_000),
];

function row(name: string): HTMLElement {
  return screen.getByRole("button", { name: new RegExp(name) });
}

describe("ProfilesPage", () => {
  beforeEach(() => {
    useSetupHandoff.getState().clear();
  });

  it("shows an empty state, then creates a profile through the sidebar's inline field", async () => {
    installFakeApi({});
    renderWithProviders(<ProfilesPage />);

    await screen.findByText("No profiles yet");
    fireEvent.click(screen.getByRole("button", { name: "Create profile" }));

    fireEvent.change(screen.getByPlaceholderText("New profile name"), {
      target: { value: "Client Kickoff" },
    });
    fireEvent.click(screen.getByRole("button", { name: "New profile" }));

    expect(await screen.findByRole("button", { name: /Client Kickoff/ })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId("editor-slug")).toHaveTextContent("client-kickoff"),
    );
    // On success the field closes.
    expect(screen.queryByPlaceholderText("New profile name")).not.toBeInTheDocument();
  });

  it("lists each profile with its call count, last date and file count, and selects the first by default", async () => {
    installFakeApi({
      profiles: [
        { name: "Interview", notes: [{ filename: "a.md", content: "a" }] },
        { name: "Standup" },
      ],
      sessionHistory: SESSIONS,
    });
    renderWithProviders(<ProfilesPage />);

    const interview = await screen.findByRole("button", { name: /Interview/ });
    await waitFor(() => expect(interview).toHaveTextContent(/2 calls · last .+ · 1 file/));
    expect(row("Standup")).toHaveTextContent("Not used yet");
    expect(interview).toHaveAttribute("aria-current", "true");
    expect(row("Standup")).not.toHaveAttribute("aria-current");
    expect(screen.getByTestId("editor-slug")).toHaveTextContent("interview");
    await waitFor(() => expect(screen.getByTestId("editor-usage")).toHaveTextContent("2"));
  });

  it("onSaved refreshes the list without changing the selection", async () => {
    const state = installFakeApi({ profiles: [{ name: "Interview" }, { name: "Standup" }] });
    renderWithProviders(<ProfilesPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Standup/ }));

    state.profiles["standup"]!.document = {
      ...state.profiles["standup"]!.document,
      name: "Standup renamed",
    };
    fireEvent.click(screen.getByRole("button", { name: "probe saved" }));

    expect(await screen.findByRole("button", { name: /Standup renamed/ })).toBeInTheDocument();
    expect(screen.getByTestId("editor-slug")).toHaveTextContent("standup");
  });

  it("after Duplicate the list refreshes before the copy is selected", async () => {
    const state = installFakeApi({ profiles: [{ name: "Interview" }] });
    renderWithProviders(<ProfilesPage />);
    await screen.findByRole("button", { name: /Interview/ });

    // The copy appears on disk; the editor reports it.
    state.profiles["standup"] = { ...state.profiles["interview"]!, slug: "standup" } as never;
    state.profiles["standup"]!.document = {
      ...state.profiles["interview"]!.document,
      slug: "standup",
      name: "Standup",
    };
    fireEvent.click(screen.getByRole("button", { name: "probe duplicated" }));

    await waitFor(() => expect(screen.getByTestId("editor-slug")).toHaveTextContent("standup"));
  });

  it("selecting a row hands that profile to the editor", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }, { name: "Standup" }] });
    renderWithProviders(<ProfilesPage />);

    fireEvent.click(await screen.findByRole("button", { name: /Standup/ }));

    expect(screen.getByTestId("editor-slug")).toHaveTextContent("standup");
    expect(row("Standup")).toHaveAttribute("aria-current", "true");
    expect(screen.getByTestId("editor-usage")).toHaveTextContent("none");
  });

  it("search filters by name ignoring case, and says so when nothing matches", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }, { name: "Standup" }] });
    renderWithProviders(<ProfilesPage />);
    await screen.findByRole("button", { name: /Interview/ });

    const search = screen.getByRole("searchbox", { name: "Search profiles" });
    fireEvent.change(search, { target: { value: "STAND" } });
    expect(screen.getByRole("button", { name: /Standup/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Interview/ })).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: "zzz" } });
    expect(screen.getByText("No profile matches “zzz”.")).toBeInTheDocument();
  });

  it("marks a confidential profile with a lock", async () => {
    installFakeApi({ profiles: [{ name: "Legal", confidential: true }, { name: "Standup" }] });
    renderWithProviders(<ProfilesPage />);

    const legal = await screen.findByRole("button", { name: /Legal/ });
    expect(within(legal).getByRole("img", { name: "Confidential" })).toBeInTheDocument();
    expect(within(row("Standup")).queryByRole("img", { name: "Confidential" })).toBeNull();
  });

  it("'+ New' reveals the name field, creates, selects the new profile and closes the field", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }] });
    renderWithProviders(<ProfilesPage />);
    await screen.findByRole("button", { name: /Interview/ });

    expect(screen.queryByPlaceholderText("New profile name")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "New" }));
    const field = screen.getByPlaceholderText("New profile name");
    expect(field).toHaveFocus();

    fireEvent.change(field, { target: { value: "Pitch" } });
    fireEvent.click(screen.getByRole("button", { name: "New profile" }));

    await waitFor(() => expect(screen.getByTestId("editor-slug")).toHaveTextContent("pitch"));
    expect(screen.queryByPlaceholderText("New profile name")).not.toBeInTheDocument();
  });

  it("opens with the name field showing when told to start creating", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }] });
    renderWithProviders(<ProfilesPage startCreating />);

    expect(await screen.findByPlaceholderText("New profile name")).toHaveFocus();
  });

  it("shows the failure under the field and keeps it open", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }], profilesLocked: true });
    renderWithProviders(<ProfilesPage />);
    await screen.findByRole("button", { name: /Interview/ });

    fireEvent.click(screen.getByRole("button", { name: "New" }));
    fireEvent.change(screen.getByPlaceholderText("New profile name"), {
      target: { value: "Pitch" },
    });
    fireEvent.click(screen.getByRole("button", { name: "New profile" }));

    await waitFor(() => expect(document.querySelector("form p")).not.toBeNull());
    expect(screen.getByPlaceholderText("New profile name")).toBeInTheDocument();
  });

  it("starting a call hands the profile to the base app, every time", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }] });
    renderWithProviders(<ProfilesPage />);

    fireEvent.click(await screen.findByRole("button", { name: "probe start call" }));
    expect(useSetupHandoff.getState().pending).toEqual({ kind: "profile", slug: "interview" });

    const first = useSetupHandoff.getState().pending;
    useSetupHandoff.getState().clear();
    fireEvent.click(screen.getByRole("button", { name: "probe start call" }));
    expect(useSetupHandoff.getState().pending).toEqual(first);
    expect(useSetupHandoff.getState().pending).not.toBe(first);
  });
});
