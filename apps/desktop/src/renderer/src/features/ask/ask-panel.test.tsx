import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { AskPanel } from "./ask-panel";

describe("AskPanel (D15: a single entry point for asking)", () => {
  it("submits a question for the selected profile and shows the streamed preview", async () => {
    const user = userEvent.setup();
    installFakeApi({
      profiles: [{ name: "Interview" }],
      askEvents: [
        { type: "text-delta", text: "The " },
        { type: "text-delta", text: "answer is 42." },
      ],
    });
    renderWithProviders(<AskPanel />);

    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Interview" })).toBeInTheDocument(),
    );

    await user.type(screen.getByPlaceholderText(/ask something/i), "What is the answer?");
    await user.click(screen.getByRole("button", { name: "Ask" }));

    await waitFor(() =>
      expect(screen.getByTestId("ask-preview")).toHaveTextContent("The answer is 42."),
    );
  });

  it("the question input clears immediately after submitting", async () => {
    const user = userEvent.setup();
    installFakeApi({ profiles: [{ name: "Interview" }], askEvents: [] });
    renderWithProviders(<AskPanel />);

    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Interview" })).toBeInTheDocument(),
    );
    const input = screen.getByPlaceholderText(/ask something/i) as HTMLInputElement;

    await user.type(input, "hello");
    await user.click(screen.getByRole("button", { name: "Ask" }));

    expect(input.value).toBe("");
  });

  it("shows the refusal reason when the confidential hard stop refuses the ask", async () => {
    const user = userEvent.setup();
    installFakeApi({
      profiles: [{ name: "Confidential meeting", confidential: true }],
      askEvents: [{ type: "refused", reason: "This profile is marked confidential..." }],
    });
    renderWithProviders(<AskPanel />);

    await waitFor(() =>
      expect(screen.getByRole("option", { name: /Confidential meeting/ })).toBeInTheDocument(),
    );

    await user.type(screen.getByPlaceholderText(/ask something/i), "What did we agree?");
    await user.click(screen.getByRole("button", { name: "Ask" }));

    expect(await screen.findByText(/not sent.*confidential/i)).toBeInTheDocument();
  });

  it("the Ask button stays disabled with no question typed, and disables again while a run is in flight", async () => {
    const user = userEvent.setup();
    installFakeApi({ profiles: [{ name: "Interview" }], askEvents: [] });
    renderWithProviders(<AskPanel />);

    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Interview" })).toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: "Ask" })).toBeDisabled();

    await user.type(screen.getByPlaceholderText(/ask something/i), "hi");
    expect(screen.getByRole("button", { name: "Ask" })).not.toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Ask" }));
    expect(screen.getByRole("button", { name: "Asking…" })).toBeDisabled();
  });

  it("offers wait / answer / cancel while recent speech is still processing, and cancel forwards that decision", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      profiles: [{ name: "Interview" }],
      askEvents: [{ type: "context-incomplete", pendingSegments: 2, reason: "2 pending" }],
    });
    renderWithProviders(<AskPanel />);

    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Interview" })).toBeInTheDocument(),
    );

    await user.type(screen.getByPlaceholderText(/ask something/i), "What did we agree?");
    await user.click(screen.getByRole("button", { name: "Ask" }));

    expect(await screen.findByRole("button", { name: "Keep waiting" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Answer with available context" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(state.resolvePendingCalls).toEqual([{ askId: "fake-ask-1", decision: "cancel" }]);
  });

  /**
   * The regression this composer's move to its own window caused, pinned at
   * the level it actually broke: nothing in this window runs the capture
   * engine — the widget's window does — so a cutoff frozen from the local
   * engine is always `null`, and `ask-session.ts` skips its barrier entirely.
   * An Ask that reaches main with `captureCutoff: null` while a session is
   * running can never wait for queued speech and can never say "recent speech
   * is still processing." That the cutoff is *not* null here is the whole
   * point; which frames it names is the capture owner's business, covered in
   * `capture-engine.test.ts`.
   */
  it("sends a real cutoff with the ask while a session runs, though this window owns no capture", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      profiles: [{ name: "Interview" }],
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [],
    });
    renderWithProviders(<AskPanel />);

    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Interview" })).toBeInTheDocument(),
    );

    await user.type(screen.getByPlaceholderText(/ask something/i), "What did they just say?");
    await user.click(screen.getByRole("button", { name: "Ask" }));

    await waitFor(() => expect(state.askCalls).toHaveLength(1));
    expect(state.askCalls[0]?.captureCutoff).not.toBeNull();
    expect(state.askCalls[0]?.captureCutoff).toMatchObject({
      atEpochMs: expect.any(Number),
      lastFrameIndexByChannel: { mic: expect.any(Number), system: expect.any(Number) },
    });
  });
});
