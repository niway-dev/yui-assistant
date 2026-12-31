import { DEFAULT_ANTHROPIC_MODEL_ID } from "@invisible-assistant/overlay-core/reasoning-selection";
import type { MutableRefObject } from "react";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import { ASK_SAVE_FAILED_MESSAGE, type AskPendingDecision } from "@shared/types/ask";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { AskPanel, type PendingAsk } from "./ask-panel";

const t = messages.en.ask;

/** `SessionProvider` reads `session.getCurrent()` asynchronously on mount — wait for that to settle before driving the composer. */
async function waitForComposerReady(): Promise<HTMLElement> {
  const input = await screen.findByPlaceholderText(/ask something/i);
  await waitFor(() => expect(input).not.toBeDisabled());
  return input;
}

describe("AskPanel (D15: a single entry point for asking)", () => {
  it("shows the model the next Ask requests first", async () => {
    installFakeApi({
      currentSession: {
        sessionId: "s1",
        profileSlug: "interview",
        settings: {
          audioMode: "both",
          captureDisplayId: null,
          transcriptionMode: "local-parakeet",
          answers: {
            version: 1,
            tier: "BYOK",
            vendor: "ANTHROPIC",
            modelId: "claude-sonnet-5-5",
            localModelId: "qwen3.5-4b-instruct",
          },
        },
      },
    });
    renderWithProviders(<AskPanel />);

    expect(await screen.findByTestId("ask-model-chip")).toHaveTextContent(
      `Model · ${DEFAULT_ANTHROPIC_MODEL_ID}`,
    );
  });

  /**
   * The composer reports the exchange upward and renders none of it. It used
   * to print the streaming answer under the input, which grew the footer token
   * by token and pushed the composer up the window mid-answer — the panel is a
   * fixed viewport, and an answer must never change where its controls are.
   */
  it("reports the question and the streaming answer upward instead of rendering them", async () => {
    const user = userEvent.setup();
    const pending: (PendingAsk | null)[] = [];
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [
        { type: "text-delta", text: "The " },
        { type: "text-delta", text: "answer is 42." },
      ],
    });
    const { container } = renderWithProviders(
      <AskPanel onPendingAskChange={(next) => pending.push(next)} />,
    );

    const input = await waitForComposerReady();
    await user.type(input, "What is the answer?");
    await user.click(screen.getByRole("button", { name: "Ask" }));

    await waitFor(() =>
      expect(pending.at(-1)).toMatchObject({
        question: "What is the answer?",
        action: "ask",
        answer: "The answer is 42.",
        settled: false,
        askId: "fake-ask-1",
        searching: false,
      }),
    );
    expect(container).not.toHaveTextContent("The answer is 42.");
  });

  /**
   * The composer's own Cancel button is gone (composer cleanup plan, PR 1) —
   * Cancel now lives on the thread's pending row (`AskBubble`'s `onCancel`),
   * which reaches this instance's `cancel()` through `cancelRequestRef`
   * exactly like `explainRequestRef` already does for Explain. This pins
   * that seam directly: the ref calling into a hung ask (`askEvents: []`
   * never delivers a terminal event) ends the run and returns the composer
   * to a usable state.
   */
  it("cancelRequestRef ends a hung ask and returns the composer to a usable state", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [],
    });
    const cancelRequestRef: MutableRefObject<(() => void) | null> = { current: null };
    renderWithProviders(<AskPanel cancelRequestRef={cancelRequestRef} />);

    const input = await waitForComposerReady();
    await user.type(input, "What is the plan?");
    await user.click(screen.getByRole("button", { name: "Ask" }));

    await waitFor(() => expect(input).toBeDisabled());
    expect(cancelRequestRef.current).not.toBeNull();
    act(() => cancelRequestRef.current?.());

    await waitFor(() => expect(input).not.toBeDisabled());
    expect(state.cancelCalls).toHaveLength(1);
  });

  it("stops reporting a pending ask once the exchange is no longer in flight", async () => {
    const user = userEvent.setup();
    const pending: (PendingAsk | null)[] = [];
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [{ type: "refused", reason: "This profile is marked confidential." }],
    });
    renderWithProviders(<AskPanel onPendingAskChange={(next) => pending.push(next)} />);

    const input = await waitForComposerReady();
    await user.type(input, "What did we agree?");
    await user.click(screen.getByRole("button", { name: "Ask" }));

    // A refused ask leaves no row behind: the thread must not keep showing a
    // question that was never sent.
    await waitFor(() => expect(pending.at(-1)).toBeNull());
  });

  /**
   * The "about the call" shortcut types nothing, and used to report nothing:
   * its answer streamed under whatever question was typed last, or nowhere at
   * all as the session's first ask. `null` is a real question here, exactly
   * as `AskEvent.question` records it, and must be reported as one.
   */
  it("reports the about-the-call shortcut as an in-flight ask with a null question", async () => {
    const pending: ({ question: string | null; answer: string } | null)[] = [];
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [{ type: "text-delta", text: "They asked about latency." }],
    });
    renderWithProviders(<AskPanel onPendingAskChange={(next) => pending.push(next)} />);
    await waitForComposerReady();

    act(() => state.emitAskAboutTheCall());

    await waitFor(() =>
      expect(pending.at(-1)).toMatchObject({
        question: null,
        action: "assist-me",
        answer: "They asked about latency.",
        settled: false,
        askId: "fake-ask-1",
      }),
    );
  });

  /**
   * "The provider finished" and "the log has it" are different moments. The
   * composer keeps reporting the final text as settled so the thread can hold
   * the row until the durable event replaces it, instead of blinking it out.
   */
  it("keeps reporting a finished answer as settled rather than dropping it on done", async () => {
    const user = userEvent.setup();
    const pending: ({ question: string | null; answer: string; settled: boolean } | null)[] = [];
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [{ type: "done", model: "gemini-2.5-flash", text: "Four.", finishReason: "stop" }],
    });
    renderWithProviders(<AskPanel onPendingAskChange={(next) => pending.push(next)} />);

    const input = await waitForComposerReady();
    await user.type(input, "2 + 2?{Enter}");

    await waitFor(() =>
      expect(pending.at(-1)).toMatchObject({
        question: "2 + 2?",
        action: "ask",
        answer: "Four.",
        settled: true,
        askId: "fake-ask-1",
      }),
    );
    // And it stays that way: the composer never follows `done` with a null.
    expect(pending.filter((entry) => entry === null)).toHaveLength(1); // the initial mount only
  });

  /**
   * ADR-0032: text the person already read is kept on screen when the run
   * ends early; the durable interrupted row replaces it by `askId`. The
   * question is not put back into the input, since it was answered in part.
   */
  it.each([
    ["an error", { type: "error" as const, message: "Gemini is unavailable right now." }],
    ["a cancel", { type: "cancelled" as const }],
  ])(
    "keeps a partly answered row settled after %s, and does not restore the question",
    async (_label, terminal) => {
      const user = userEvent.setup();
      const pending: (PendingAsk | null)[] = [];
      installFakeApi({
        currentSession: { sessionId: "s1", profileSlug: "interview" },
        askEvents: [{ type: "text-delta", text: "Half an answer" }, terminal],
      });
      renderWithProviders(<AskPanel onPendingAskChange={(next) => pending.push(next)} />);

      const input = await waitForComposerReady();
      await user.type(input, "2 + 2?{Enter}");

      await waitFor(() =>
        expect(pending.at(-1)).toMatchObject({
          answer: "Half an answer",
          settled: true,
          askId: "fake-ask-1",
        }),
      );
      expect(input).toHaveValue("");
      expect(input).not.toBeDisabled();
    },
  );

  it("marks a full answer whose save failed as unsaved, and keeps it on screen", async () => {
    const user = userEvent.setup();
    const pending: (PendingAsk | null)[] = [];
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [
        { type: "text-delta", text: "Four." },
        { type: "error", message: ASK_SAVE_FAILED_MESSAGE },
      ],
    });
    renderWithProviders(<AskPanel onPendingAskChange={(next) => pending.push(next)} />);

    const input = await waitForComposerReady();
    await user.type(input, "2 + 2?{Enter}");

    await waitFor(() =>
      expect(pending.at(-1)).toMatchObject({ answer: "Four.", settled: true, unsaved: true }),
    );
  });

  /**
   * Defect 1: the ask must use the session's own profile, never the first
   * entry of whatever `useProfiles()` happens to have fetched at mount. The
   * profiles list here deliberately puts a *different* profile first, so a
   * regression that reintroduces `profiles[0]?.slug` as a fallback fails
   * this test immediately instead of passing by coincidence.
   */
  it("asks using the session's profile, not the first entry in the profiles list", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      profiles: [{ name: "Design review" }, { name: "Interview" }],
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [],
    });
    renderWithProviders(<AskPanel />);

    const input = await waitForComposerReady();
    await user.type(input, "What did we agree?");
    await user.click(screen.getByRole("button", { name: "Ask" }));

    await waitFor(() => expect(state.askCalls).toHaveLength(1));
    expect(state.askCalls[0]?.profileSlug).toBe("interview");
  });

  it("the question input clears immediately after submitting", async () => {
    const user = userEvent.setup();
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [],
    });
    renderWithProviders(<AskPanel />);

    const input = (await waitForComposerReady()) as HTMLTextAreaElement;
    await user.type(input, "hello");
    await user.click(screen.getByRole("button", { name: "Ask" }));

    expect(input.value).toBe("");
  });

  /**
   * The composer stays quiet while asking (composer cleanup plan, PR 1): the
   * placeholder never changes and the input is simply disabled — the
   * in-flight status lives on the thread's pending row instead.
   */
  it("sends a context ask from the primary button and disables the composer without changing its placeholder", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [],
    });
    renderWithProviders(<AskPanel />);

    const input = await waitForComposerReady();
    await user.type(input, "What is 2 + 2?");
    await user.click(screen.getByRole("button", { name: "Ask" }));

    await waitFor(() => expect(state.askCalls).toHaveLength(1));
    expect(state.askCalls[0]).toMatchObject({ mode: "context" });
    expect(screen.getByPlaceholderText(/ask something/i)).toBeDisabled();
  });

  it("sends a general Ask only from the secondary button, without call context", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [],
    });
    renderWithProviders(<AskPanel />);

    const input = await waitForComposerReady();
    await user.type(input, "What is 2 + 2?");
    await user.click(screen.getByRole("button", { name: "Ask without call context" }));

    await waitFor(() => expect(state.askCalls).toHaveLength(1));
    expect(state.askCalls[0]).toMatchObject({ action: "ask", mode: "general" });
  });

  it("sends a context Ask with Enter", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [],
    });
    renderWithProviders(<AskPanel />);

    const input = await waitForComposerReady();
    await user.type(input, "Help me now{Enter}");
    await waitFor(() => expect(state.askCalls).toHaveLength(1));
    expect(state.askCalls[0]).toMatchObject({
      action: "ask",
      question: "Help me now",
      mode: "context",
    });
  });

  /**
   * The composer's own visible hint (`ask.shortcuts`) advertises "⌘/Ctrl +
   * Enter: assist me" and "⌘/Ctrl + Shift + Enter: assist me with a
   * screenshot" — these exercise those exact chords through the input, not
   * just the global shortcuts, and the test below confirms plain Enter still
   * behaves as a context Ask.
   */
  it("runs Assist me on Cmd/Ctrl+Enter in the composer", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [],
    });
    renderWithProviders(<AskPanel />);

    const input = await waitForComposerReady();
    await user.type(input, "{Control>}{Enter}{/Control}");

    await waitFor(() => expect(state.askCalls).toHaveLength(1));
    expect(state.captureScreenshotForAskCalls).toBe(0);
    expect(state.askCalls[0]).toMatchObject({ action: "assist-me", question: null });
  });

  it("runs Assist me with a screenshot on Cmd/Ctrl+Shift+Enter in the composer", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [],
    });
    renderWithProviders(<AskPanel />);

    const input = await waitForComposerReady();
    await user.type(input, "Solve this code problem");
    await user.type(input, "{Control>}{Shift>}{Enter}{/Shift}{/Control}");

    await waitFor(() => expect(state.askCalls).toHaveLength(1));
    expect(state.captureScreenshotForAskCalls).toBe(1);
    expect(state.askCalls[0]).toMatchObject({
      action: "analyze-screen",
      question: "Solve this code problem",
      imageRef: "screenshots/ask-capture.png",
    });
  });

  it("still sends a plain Ask on Enter alone, unaffected by the Cmd/Ctrl+Enter chord", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [],
    });
    renderWithProviders(<AskPanel />);

    const input = await waitForComposerReady();
    await user.type(input, "A different question{Enter}");

    await waitFor(() => expect(state.askCalls).toHaveLength(1));
    expect(state.captureScreenshotForAskCalls).toBe(0);
    expect(state.askCalls[0]).toMatchObject({
      action: "ask",
      question: "A different question",
      mode: "context",
    });
  });

  it("captures and sends an image when the screen-analysis shortcut fires", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [],
    });
    renderWithProviders(<AskPanel />);

    const input = await waitForComposerReady();
    await user.type(input, "Solve this code problem");
    act(() => state.emitAnalyzeScreen());

    await waitFor(() => expect(state.askCalls).toHaveLength(1));
    expect(state.captureScreenshotForAskCalls).toBe(1);
    expect(state.threadEvents).toHaveLength(0);
    expect(state.askCalls[0]).toMatchObject({
      action: "analyze-screen",
      question: "Solve this code problem",
      imageRef: "screenshots/ask-capture.png",
    });
  });

  /**
   * Capture and the global shortcut both run a Vision Ask now, so this is the
   * only surviving way to file a screenshot the roadmap still calls a
   * standalone `screen` event. Without a test, retiring the whole durable
   * event kind is a one-line accident nobody notices.
   */
  it("files a standalone screen event, asking nothing, from the save-screenshot control", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [],
    });
    renderWithProviders(<AskPanel />);

    await waitForComposerReady();
    await user.click(screen.getByRole("button", { name: "Save a screenshot to the thread" }));

    await waitFor(() => expect(state.threadEvents).toHaveLength(1));
    expect(state.threadEvents[0]).toMatchObject({ kind: "screen" });
    expect(state.askCalls).toHaveLength(0);
    expect(state.captureScreenshotForAskCalls).toBe(0);
  });

  /**
   * A refusal no longer shows anywhere under the composer (composer cleanup
   * plan, PR 1) — it becomes a durable outcome row on the thread instead
   * (`ask.ipc.ts`, `AskBubble`). What this composer still owns is restoring
   * the typed question so the person can edit or resend it (decision 2).
   */
  it("restores the typed question to the input when the confidential hard stop refuses the ask", async () => {
    const user = userEvent.setup();
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "confidential-meeting" },
      askEvents: [{ type: "refused", reason: "This profile is marked confidential..." }],
    });
    renderWithProviders(<AskPanel />);

    const input = await waitForComposerReady();
    await user.type(input, "What did we agree?");
    await user.click(screen.getByRole("button", { name: "Ask" }));

    await waitFor(() => expect(input).toHaveValue("What did we agree?"));
    expect(input).not.toBeDisabled();
  });

  it("the primary button is a live Assist me while empty, becomes Ask once text is typed, and disables while a run is in flight, keeping its label", async () => {
    const user = userEvent.setup();
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [],
    });
    renderWithProviders(<AskPanel />);

    const input = await waitForComposerReady();
    const composerRow = within(input.parentElement!);
    expect(composerRow.getByRole("button", { name: "Assist me" })).not.toBeDisabled();
    expect(composerRow.queryByRole("button", { name: "Ask" })).not.toBeInTheDocument();

    await user.type(input, "hi");
    expect(composerRow.getByRole("button", { name: "Ask" })).not.toBeDisabled();

    await user.click(composerRow.getByRole("button", { name: "Ask" }));
    // The label stays "Ask" while asking (composer cleanup plan, PR 1) even
    // though sending emptied the input — the in-flight state is the pending
    // row's, not a second copy on this button.
    expect(composerRow.getByRole("button", { name: "Ask" })).toBeDisabled();
  });

  it("the primary button sends an assist-me action with a null question when the composer is empty", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [],
    });
    renderWithProviders(<AskPanel />);

    const input = await waitForComposerReady();
    await user.click(within(input.parentElement!).getByRole("button", { name: "Assist me" }));

    await waitFor(() => expect(state.askCalls).toHaveLength(1));
    expect(state.askCalls[0]).toMatchObject({ action: "assist-me", question: null });
    expect(within(input.parentElement!).getByRole("button", { name: "Assist me" })).toBeDisabled();
  });

  /**
   * The pending-speech decision buttons moved to the thread's pending row
   * (`AskBubble`); this composer's own part is exposing `resolvePending`
   * through `resolvePendingRef`, the same imperative-ref seam
   * `explainRequestRef`/`cancelRequestRef` already use.
   */
  it("resolvePendingRef forwards a decision while recent speech is still processing", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [{ type: "context-incomplete", pendingSegments: 2, reason: "2 pending" }],
    });
    const resolvePendingRef: MutableRefObject<((decision: AskPendingDecision) => void) | null> = {
      current: null,
    };
    renderWithProviders(<AskPanel resolvePendingRef={resolvePendingRef} />);

    const input = await waitForComposerReady();
    await user.type(input, "What did we agree?");
    await user.click(screen.getByRole("button", { name: "Ask" }));

    await waitFor(() => expect(resolvePendingRef.current).not.toBeNull());
    act(() => resolvePendingRef.current?.("cancel"));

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
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [],
    });
    renderWithProviders(<AskPanel />);

    const input = await waitForComposerReady();
    await user.type(input, "What did they just say?");
    await user.click(screen.getByRole("button", { name: "Ask" }));

    await waitFor(() => expect(state.askCalls).toHaveLength(1));
    expect(state.askCalls[0]?.captureCutoff).not.toBeNull();
    expect(state.askCalls[0]?.captureCutoff).toMatchObject({
      atEpochMs: expect.any(Number),
      lastFrameIndexByChannel: { mic: expect.any(Number), system: expect.any(Number) },
    });
  });

  it("the Assist me button sends an assist-me action with the typed text and clears the composer", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [],
    });
    renderWithProviders(<AskPanel />);
    const input = await waitForComposerReady();
    await user.type(input, "supporting facts please");
    await user.click(screen.getByRole("button", { name: "Assist me" }));
    await waitFor(() => expect(state.askCalls).toHaveLength(1));
    expect(state.askCalls[0]).toMatchObject({
      action: "assist-me",
      question: "supporting facts please",
    });
    expect(state.askCalls[0]!.imageRef ?? null).toBeNull();
    expect(state.captureScreenshotForAskCalls).toBe(0);
    expect(input).toHaveValue("");
  });

  it("the Analyze screen button captures once and sends analyze-screen with a null question", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [],
    });
    renderWithProviders(<AskPanel />);
    await waitForComposerReady();
    await user.click(screen.getByRole("button", { name: "Analyze screen" }));
    await waitFor(() => expect(state.askCalls).toHaveLength(1));
    expect(state.captureScreenshotForAskCalls).toBe(1);
    expect(state.askCalls[0]).toMatchObject({
      action: "analyze-screen",
      question: null,
      imageRef: "screenshots/ask-capture.png",
    });
  });

  it("a failed capture shows the failure and sends nothing", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      threadCaptureResult: null,
    });
    renderWithProviders(<AskPanel />);
    await waitForComposerReady();
    await user.click(screen.getByRole("button", { name: "Analyze screen" }));
    await screen.findByText(messages.en.ask.captureFailed);
    expect(state.askCalls).toHaveLength(0);
  });

  it("the about-the-call shortcut runs assist-me and reports a pending row with that action", async () => {
    const pending: (PendingAsk | null)[] = [];
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      askEvents: [],
    });
    renderWithProviders(<AskPanel onPendingAskChange={(p) => pending.push(p)} />);
    await waitForComposerReady();
    act(() => state.emitAskAboutTheCall());
    await waitFor(() => expect(state.askCalls).toHaveLength(1));
    expect(state.askCalls[0]).toMatchObject({ action: "assist-me", question: null });
    expect(pending.at(-1)).toMatchObject({ action: "assist-me", question: null, settled: false });
  });

  describe("no active session", () => {
    /**
     * "With no session there is no ask, which the panel only renders during
     * one anyway — but make the disabled path honest rather than silently
     * inert." Rather than a stale-profile fallback letting the composer look
     * usable against a profile the session never chose, absent a session it
     * stays visibly, honestly disabled.
     */
    it("keeps the composer disabled and does not submit when no session is active", async () => {
      const state = installFakeApi({
        profiles: [{ name: "Interview" }],
        askEvents: [],
      });
      renderWithProviders(<AskPanel />);

      const input = await screen.findByPlaceholderText(/ask something/i);
      await waitFor(() => expect(input).toBeDisabled());
      // Empty composer: the primary button reads "Assist me", and it is
      // disabled for having no session, not for being empty.
      expect(
        within(input.parentElement!).getByRole("button", { name: "Assist me" }),
      ).toBeDisabled();

      expect(state.askCalls).toHaveLength(0);
    });

    it("ignores the askAboutTheCall shortcut broadcast when no session is active", async () => {
      const state = installFakeApi({ profiles: [{ name: "Interview" }], askEvents: [] });
      renderWithProviders(<AskPanel />);

      await waitFor(() => expect(screen.getByPlaceholderText(/ask something/i)).toBeDisabled());
      act(() => state.emitAskAboutTheCall());

      expect(state.askCalls).toHaveLength(0);
    });
  });

  describe("Recap", () => {
    it("clicking Recap calls recap.generate once, disables the button while running, and shows the chunk progress", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        currentSession: { sessionId: "s1", profileSlug: "interview" },
        recapEvents: [{ type: "progress", chunk: 1, chunks: 2 }],
      });
      renderWithProviders(<AskPanel />);

      await waitForComposerReady();
      const recapButton = screen.getByRole("button", { name: t.recap });
      expect(recapButton).not.toBeDisabled();

      await user.click(recapButton);

      expect(state.recapCalls).toHaveLength(1);
      await waitFor(() => expect(recapButton).toBeDisabled());
      await screen.findByText("Recapping… (1/2)");
    });

    it("shows a visible notice when a recap is cancelled, rather than silently returning to idle", async () => {
      const user = userEvent.setup();
      installFakeApi({
        currentSession: { sessionId: "s1", profileSlug: "interview" },
        recapEvents: [{ type: "cancelled" }],
      });
      renderWithProviders(<AskPanel />);

      await waitForComposerReady();
      await user.click(screen.getByRole("button", { name: t.recap }));

      await screen.findByText(t.cancelled);
    });

    it("disables the Recap button while a pending decision is showing, and a click there does not clear the prompt (item 1, 2026-09-11 fix wave)", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        currentSession: { sessionId: "s1", profileSlug: "interview" },
        recapEvents: [
          { type: "context-incomplete", pendingSegments: 2, reason: "still transcribing" },
        ],
      });
      renderWithProviders(<AskPanel />);

      await waitForComposerReady();
      const recapButton = screen.getByRole("button", { name: t.recap });
      await user.click(recapButton);

      const prompt = await screen.findByText("still transcribing");
      await waitFor(() => expect(recapButton).toBeDisabled());
      expect(state.recapCalls).toHaveLength(1);

      // Disabled, so a click here is a no-op: it must not fire a second
      // `recap.generate` call and must not clear the pending prompt.
      await user.click(recapButton);
      expect(state.recapCalls).toHaveLength(1);
      expect(prompt).toBeInTheDocument();

      // The barrier offers no "answer now" for Recap (item 2): only wait and
      // cancel.
      expect(screen.queryByRole("button", { name: t.answerNow })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: t.keepWaiting })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: t.cancel })).toBeInTheDocument();
    });
  });
  describe("in a solo session (ADR-0088)", () => {
    const soloSession = {
      sessionId: "s1",
      profileSlug: "interview",
      settings: {
        audioMode: "microphone" as const,
        kind: "solo" as const,
        captureDisplayId: null,
        transcriptionMode: "local-parakeet" as const,
        answers: {
          version: 1 as const,
          tier: "BYOK" as const,
          vendor: "GEMINI" as const,
          modelId: "gemini-3.8-flash",
          localModelId: "qwen3.5-4b-instruct",
        },
      },
    };

    it("names the action Help me, and it still sends assist-me", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ currentSession: soloSession, askEvents: [] });
      renderWithProviders(<AskPanel />);

      const input = await waitForComposerReady();
      expect(screen.getAllByRole("button", { name: t.helpMe })).toHaveLength(2);
      expect(screen.queryByRole("button", { name: t.assistMe })).not.toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: t.helpMe })[0]).toHaveAccessibleDescription(
        t.helpMeTitle,
      );

      await user.click(within(input.parentElement!).getByRole("button", { name: t.helpMe }));

      await waitFor(() => expect(state.askCalls).toHaveLength(1));
      expect(state.askCalls[0]).toMatchObject({ action: "assist-me", question: null });
    });

    it("keeps Assist me in a call session", async () => {
      installFakeApi({
        currentSession: { sessionId: "s1", profileSlug: "interview" },
        askEvents: [],
      });
      renderWithProviders(<AskPanel />);

      await waitForComposerReady();
      expect(screen.getAllByRole("button", { name: t.assistMe })).toHaveLength(2);
      expect(screen.queryByRole("button", { name: t.helpMe })).not.toBeInTheDocument();
    });
  });
});
