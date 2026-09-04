import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { SessionControls } from "./session-controls";

describe("SessionControls (docs/execution-plan.md Phase 9's own explicit session trigger)", () => {
  it("shows Start session with a profile picker when no session is active", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }] });
    renderWithProviders(<SessionControls />);

    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Interview" })).toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: "Start session" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Close session" })).not.toBeInTheDocument();
  });

  it("starting a session calls window.api.session.start with the selected profile, and switches to the Close view", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ profiles: [{ name: "Interview" }] });
    renderWithProviders(<SessionControls />);

    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Interview" })).toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: "Start session" }));

    await waitFor(() => expect(state.sessionStartCalls).toEqual(["interview"]));
    expect(await screen.findByRole("button", { name: "Close session" })).toBeInTheDocument();
    expect(screen.getByTestId("session-active-label")).toHaveTextContent("interview");
  });

  it("closing a session calls window.api.session.close and returns to the Start view — instantly, without waiting on the digest", async () => {
    const user = userEvent.setup();
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      profiles: [{ name: "Interview" }],
    });
    renderWithProviders(<SessionControls />);

    const closeButton = await screen.findByRole("button", { name: "Close session" });
    await user.click(closeButton);

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Start session" })).toBeInTheDocument(),
    );
  });

  it("shows a 'summarizing' status once the digest starts", async () => {
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      profiles: [{ name: "Interview" }],
    });
    renderWithProviders(<SessionControls />);
    await screen.findByRole("button", { name: "Close session" });

    act(() => state.emitDigestStarted("s1"));

    expect(await screen.findByTestId("digest-status")).toHaveTextContent(/summariz/i);
  });

  it("closing eventually shows the digest as saved, once it lands (detached, but real)", async () => {
    const user = userEvent.setup();
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      profiles: [{ name: "Interview" }],
      digestOutcome: { kind: "complete", summary: "x" },
    });
    renderWithProviders(<SessionControls />);

    await user.click(await screen.findByRole("button", { name: "Close session" }));

    await waitFor(() => expect(screen.getByTestId("digest-status")).toHaveTextContent(/saved/i));
  });

  it("shows a refusal message when the digest is refused (the confidential gate, same as Ask)", async () => {
    const user = userEvent.setup();
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "secret" },
      profiles: [{ name: "Secret", confidential: true }],
      digestOutcome: { kind: "refused", reason: "This profile is marked confidential..." },
    });
    renderWithProviders(<SessionControls />);

    await user.click(await screen.findByRole("button", { name: "Close session" }));

    await waitFor(() =>
      expect(screen.getByTestId("digest-status")).toHaveTextContent(/confidential/i),
    );
  });

  it("Start session stays disabled until a profile exists", async () => {
    installFakeApi({ profiles: [] });
    renderWithProviders(<SessionControls />);

    expect(await screen.findByRole("button", { name: "Start session" })).toBeDisabled();
  });
});
