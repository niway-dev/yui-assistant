import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { MeetingThread, SessionSummary } from "@shared/types";
import { HomePage, type HomePageProps } from "@renderer/features/home/home-page";
import { installFakeApi } from "@renderer/test/fake-api";
import { DEFAULT_SETTINGS, renderWithProviders } from "@renderer/test/render";

/** `deriveProfileSlug` of the seeded names — the fake seeds profiles by name only. */
const SALES = "sales";
const ENGINEERING = "engineering";

function thread(overrides: Partial<MeetingThread> & { id: string; name: string }): MeetingThread {
  return {
    defaultProfileSlug: null,
    preparation: "",
    commitments: [],
    decisions: [],
    proposals: [],
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

const ACME = thread({
  id: "t-acme",
  name: "Acme renewal",
  defaultProfileSlug: SALES,
  preparation: "Ask about the budget",
  commitments: [
    { id: "c1", text: "Send the proposal", sourceSessionId: null, createdAt: 1, status: "open" },
  ],
});
const BEACON = thread({ id: "t-beacon", name: "Beacon pilot", defaultProfileSlug: SALES });

const ACME_CALL: SessionSummary = {
  sessionId: "s1",
  profileSlug: SALES,
  startedAt: 10,
  endedAt: 20,
  digest: { status: "complete", attempts: 1 },
  threadId: "t-acme",
};

function renderHome(props: Partial<HomePageProps> = {}) {
  renderWithProviders(
    <HomePage
      onOpenSettings={vi.fn()}
      onOpenHistory={props.onOpenHistory ?? vi.fn()}
      onOpenProfiles={vi.fn()}
      onOpenSetup={vi.fn()}
      launchRequest={props.launchRequest ?? null}
    />,
    DEFAULT_SETTINGS,
    false,
  );
}

async function startButton(): Promise<HTMLElement> {
  const button = screen.getByRole("button", { name: /^Start/ });
  await waitFor(() => expect(button).toBeEnabled());
  return button;
}

describe("Home — meeting threads (ADR-0050)", () => {
  it("lists recent threads with calls, open commitments and default help; Continue fills Before you start", async () => {
    const user = userEvent.setup();
    installFakeApi({
      profiles: [{ name: "Sales" }, { name: "Engineering" }],
      sessionHistory: [ACME_CALL],
      meetingThreads: [ACME, BEACON],
    });
    renderHome();

    const recent = await screen.findByRole("region", { name: "Recent threads" });
    expect(within(recent).getByText("1 call · 1 open · default help Sales")).toBeInTheDocument();

    await user.click(within(recent).getByRole("button", { name: "Continue Acme renewal" }));
    expect(screen.getByLabelText("Thread")).toHaveValue("t-acme");
    expect(screen.getByLabelText("Help")).toHaveValue(SALES);
    // The preparation waiting in the thread, and where it goes.
    expect(screen.getByText("Ask about the budget")).toBeInTheDocument();
    expect(
      screen.getByText("Help: Sales · Thread: Acme renewal · Answers: Cloud"),
    ).toBeInTheDocument();
  });

  it("starts the session in the chosen thread", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      profiles: [{ name: "Sales" }],
      meetingThreads: [ACME],
    });
    renderHome();

    await user.selectOptions(await screen.findByLabelText("Thread"), "t-acme");
    await user.click(await startButton());
    await waitFor(() =>
      expect(state.sessionStarts.at(-1)).toMatchObject({
        profileSlug: SALES,
        launch: { threadId: "t-acme" },
      }),
    );
    // The fake, like main, moved the preparation out of the thread.
    expect(state.meetingThreads[0]?.preparation).toBe("");
  });

  it("changing the help keeps an explicitly chosen thread, and says it usually uses another help", async () => {
    const user = userEvent.setup();
    installFakeApi({
      profiles: [{ name: "Sales" }, { name: "Engineering" }],
      meetingThreads: [ACME],
    });
    renderHome({ launchRequest: { threadId: "t-acme", nonce: 1 } });

    await waitFor(() => expect(screen.getByLabelText("Thread")).toHaveValue("t-acme"));
    await user.selectOptions(screen.getByLabelText("Help"), ENGINEERING);
    expect(screen.getByLabelText("Thread")).toHaveValue("t-acme");
    expect(
      screen.getByText("This thread usually uses Sales. Destination stays Acme renewal."),
    ).toBeInTheDocument();
  });

  it("a profile's default thread is preselected with that profile, and cleared by another", async () => {
    const user = userEvent.setup();
    installFakeApi({
      profiles: [{ name: "Sales" }, { name: "Engineering" }],
      meetingThreads: [ACME],
      profileDefaultThreads: { [SALES]: "t-acme" },
    });
    renderHome();

    await user.click(await screen.findByRole("button", { name: "Engineering" }));
    expect(screen.getByLabelText("Thread")).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "Sales" }));
    expect(screen.getByLabelText("Thread")).toHaveValue("t-acme");
    await user.click(screen.getByRole("button", { name: "Engineering" }));
    expect(screen.getByLabelText("Thread")).toHaveValue("");
  });

  it("the Quick call card starts with no thread, whatever thread is selected", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ profiles: [{ name: "Sales" }], meetingThreads: [ACME] });
    renderHome();

    await user.selectOptions(await screen.findByLabelText("Thread"), "t-acme");
    const card = screen.getByRole("button", { name: /^Quick call/ });
    await waitFor(() => expect(card).toBeEnabled());
    await user.click(card);
    await waitFor(() => expect(state.sessionStarts.at(-1)?.profileSlug).toBe("quick-call"));
    expect(state.sessionStarts.at(-1)?.launch).toBeUndefined();
    expect(state.meetingThreads[0]?.preparation).toBe("Ask about the budget");
  });

  it("New thread needs only a name: Start waits for it, then creates the thread and starts in it", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ profiles: [{ name: "Sales" }] });
    renderHome();

    await user.selectOptions(await screen.findByLabelText("Thread"), "__new__");
    const start = screen.getByRole("button", { name: /^Start/ });
    expect(start).toBeDisabled();
    await user.type(screen.getByRole("textbox", { name: "Thread name" }), "Candidate Maya");
    await user.click(await startButton());

    await waitFor(() => expect(state.meetingThreads).toHaveLength(1));
    expect(state.meetingThreads[0]).toMatchObject({
      name: "Candidate Maya",
      defaultProfileSlug: SALES,
    });
    expect(state.sessionStarts.at(-1)?.launch).toEqual({ threadId: state.meetingThreads[0]?.id });
  });
});
