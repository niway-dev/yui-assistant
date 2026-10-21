import type { AskThreadRow } from "@invisible-assistant/overlay-core/thread-view";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { AskBubble } from "./ask-bubble";

/** `renderWithProviders` always renders in `en` — read the copy through the
 * same catalog the component does, so a wording change cannot leave a stale
 * test passing. */
const t = messages.en.panel;
const askT = messages.en.ask;

// `satisfies` rather than `: AskThreadRow`: these fixtures keep their literal
// `question` types (`string`, not the interface's `string | null`), so tests
// below can pass `COMPLETED.question` straight to `getByText` — while still
// checking each fixture actually conforms to `AskThreadRow`'s shape.
const COMPLETED = {
  kind: "ask",
  question: "what is D22?",
  answer: "the length-based cut",
  t: 1,
} satisfies AskThreadRow;

const PENDING = {
  kind: "ask",
  question: "what is D23?",
  answer: "",
  t: 2,
} satisfies AskThreadRow;

/** A no-text ask (the `askAboutTheCall` shortcut): nobody typed a question. */
const ABOUT_THE_CALL = {
  kind: "ask",
  question: null,
  answer: "Nobody has asked you anything yet in this call.",
  t: 3,
} satisfies AskThreadRow;

describe("AskBubble", () => {
  it("renders the question and the answer for a completed ask", () => {
    installFakeApi();
    renderWithProviders(<AskBubble row={COMPLETED} focused={false} locale="en" />);
    expect(screen.getByText(COMPLETED.question)).toBeInTheDocument();
    expect(screen.getByText(COMPLETED.answer)).toBeInTheDocument();
  });

  it("marks a completed ask as data-completed=true", () => {
    installFakeApi();
    const { container } = renderWithProviders(
      <AskBubble row={COMPLETED} focused={false} locale="en" />,
    );
    expect(container.querySelector('[data-completed="true"]')).toBeInTheDocument();
  });

  it("renders a pending placeholder, never a blank answer, for an empty-string answer", () => {
    installFakeApi();
    const { container } = renderWithProviders(
      <AskBubble row={PENDING} focused={false} locale="en" />,
    );
    expect(screen.getByText(/waiting for an answer/i)).toBeInTheDocument();
    // The "answer" paragraph variant never renders for a pending ask — only
    // the "pending" placeholder paragraph does.
    expect(container.querySelectorAll("p")).toHaveLength(2); // question + pending placeholder
  });

  it("marks a pending ask as data-completed=false", () => {
    installFakeApi();
    const { container } = renderWithProviders(
      <AskBubble row={PENDING} focused={false} locale="en" />,
    );
    expect(container.querySelector('[data-completed="false"]')).toBeInTheDocument();
  });

  it("renders the attached screenshot when present", async () => {
    installFakeApi();
    renderWithProviders(
      <AskBubble
        row={{ ...COMPLETED, attachedScreenshot: { imageRef: "screenshots/a.png", t: 0 } }}
        focused={false}
        locale="en"
      />,
    );
    expect(await screen.findByRole("img")).toBeInTheDocument();
  });

  it("renders no screenshot figure when none is attached", () => {
    installFakeApi();
    renderWithProviders(<AskBubble row={COMPLETED} focused={false} locale="en" />);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.queryByText(/loading screenshot/i)).not.toBeInTheDocument();
  });

  /**
   * The point of Defect 2's fix: a no-text ask's `question` is `null`, and
   * this bubble must render that as "About the call" — never the literal
   * word "null" and never the instruction main substituted for the
   * provider. Written so it cannot pass vacuously: the answer is asserted
   * present first, which fails on an empty render, before the question
   * text is asserted at all.
   */
  it("renders a null question as panel.aboutTheCall, never the literal word null", () => {
    installFakeApi();
    renderWithProviders(<AskBubble row={ABOUT_THE_CALL} focused={false} locale="en" />);
    expect(screen.getByText(ABOUT_THE_CALL.answer)).toBeInTheDocument();
    expect(screen.getByText(t.aboutTheCall)).toBeInTheDocument();
    expect(screen.queryByText("null")).not.toBeInTheDocument();
  });

  it("reflects the focused prop via data-focused", () => {
    installFakeApi();
    const unfocused = renderWithProviders(
      <AskBubble row={COMPLETED} focused={false} locale="en" />,
    );
    expect(unfocused.container.querySelector('[data-focused="false"]')).toBeInTheDocument();

    const focused = renderWithProviders(<AskBubble row={COMPLETED} focused={true} locale="en" />);
    expect(focused.container.querySelector('[data-focused="true"]')).toBeInTheDocument();
  });
});

/**
 * A question and an answer sat in one card with nothing saying which half
 * came from whom — the answer read as text the app had simply produced.
 */
describe("AskBubble cut-off answer (ADR-0034 D3)", () => {
  it("keeps an answer cut at the length limit as completed, with a note", () => {
    installFakeApi();
    const { container } = renderWithProviders(
      <AskBubble row={{ ...COMPLETED, finishReason: "length" }} focused={false} locale="en" />,
    );

    expect(screen.getByText(COMPLETED.answer)).toBeInTheDocument();
    expect(screen.getByText(messages.en.thread.answerCutOff)).toBeInTheDocument();
    expect(container.querySelector('[data-completed="true"]')).toBeInTheDocument();
  });

  it("shows no note on an answer that finished normally", () => {
    installFakeApi();
    renderWithProviders(<AskBubble row={COMPLETED} focused={false} locale="en" />);

    expect(screen.queryByText(messages.en.thread.answerCutOff)).toBeNull();
  });

  it("names the model that answered, and the requested one after a fallback", () => {
    installFakeApi();
    const { unmount } = renderWithProviders(
      <AskBubble row={{ ...COMPLETED, modelId: "gemini-3.8-flash" }} focused={false} locale="en" />,
    );
    expect(screen.getByTestId("ask-answer-model")).toHaveTextContent(
      "Answered by gemini-3.8-flash",
    );

    unmount();

    renderWithProviders(
      <AskBubble
        row={{
          ...COMPLETED,
          modelId: "gemini-3.5-flash-lite",
          requestedModelId: "gemini-3.8-flash",
        }}
        focused={false}
        locale="en"
      />,
    );
    expect(screen.getByTestId("ask-answer-model")).toHaveTextContent(
      "Answered by gemini-3.5-flash-lite · fallback from gemini-3.8-flash",
    );
  });

  it("shows no model line on an answer saved before models were recorded", () => {
    installFakeApi();
    renderWithProviders(<AskBubble row={COMPLETED} focused={false} locale="en" />);
    expect(screen.queryByTestId("ask-answer-model")).toBeNull();
  });
});

describe("AskBubble interrupted answer (ADR-0032)", () => {
  const INTERRUPTED = {
    kind: "ask",
    t: 1,
    question: "what is D22?",
    answer: "The length-based",
    askId: "a1",
    action: "ask",
    mode: "context",
    sources: { profile: true, transcript: "bounded", image: false },
    // Never written on an interrupted row; set here to prove the guard does
    // not depend on it.
    evidenceRef: "evidence/a1.json",
    outcome: { kind: "interrupted", phase: "answer", cause: "user" },
  } satisfies AskThreadRow;

  it("renders the kept text with its cause, no Explain and no source badges, and is not a completed answer", () => {
    installFakeApi();
    const { container } = renderWithProviders(
      <AskBubble row={INTERRUPTED} focused={false} locale="en" onExplain={vi.fn()} />,
    );

    expect(screen.getByText("The length-based")).toBeInTheDocument();
    expect(screen.getByText(messages.en.thread.outcomeInterruptedUser)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: messages.en.thread.explainSolution })).toBeNull();
    expect(screen.queryByRole("list", { name: messages.en.thread.sourcesLabel })).toBeNull();
    expect(container.querySelector('[data-completed="false"]')).toBeInTheDocument();
  });

  it.each([
    ["session-closed", messages.en.thread.outcomeInterruptedSessionClosed],
    ["timeout", messages.en.thread.outcomeInterruptedTimeout],
    ["error", messages.en.thread.outcomeInterruptedError],
  ] as const)("names the %s cause", (cause, label) => {
    installFakeApi();
    renderWithProviders(
      <AskBubble
        row={{ ...INTERRUPTED, outcome: { kind: "interrupted", phase: "answer", cause } }}
        focused={false}
        locale="en"
      />,
    );

    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it("never counts a row with an outcome as completed, even with text", () => {
    installFakeApi();
    const { container } = renderWithProviders(
      <AskBubble
        row={{ ...COMPLETED, outcome: { kind: "error", phase: "answer" } }}
        focused={false}
        locale="en"
      />,
    );

    expect(container.querySelector('[data-completed="false"]')).toBeInTheDocument();
  });

  it("offers Stop on a row that is still streaming text", () => {
    installFakeApi();
    const onCancel = vi.fn();
    renderWithProviders(
      <AskBubble row={COMPLETED} focused={false} locale="en" onCancel={onCancel} />,
    );

    fireEvent.click(screen.getByRole("button", { name: askT.stopRun }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("says a settled answer that could not be saved was not saved", () => {
    installFakeApi();
    renderWithProviders(<AskBubble row={COMPLETED} focused={false} locale="en" unsaved />);

    expect(screen.getByText(messages.en.thread.answerNotSaved)).toBeInTheDocument();
  });
});

describe("AskBubble attribution", () => {
  it("names you above the question and the assistant above the answer", () => {
    installFakeApi();
    renderWithProviders(<AskBubble row={COMPLETED} focused={false} locale="en" />);

    expect(screen.getByText(messages.en.thread.speakerMe)).toBeInTheDocument();
    expect(screen.getByText(messages.en.thread.speakerAssistant)).toBeInTheDocument();
  });

  it("names the assistant above a pending answer too — it is who the wait is on", () => {
    installFakeApi();
    renderWithProviders(<AskBubble row={PENDING} focused={false} locale="en" />);

    expect(screen.getByText(messages.en.thread.speakerAssistant)).toBeInTheDocument();
    expect(screen.getByText(messages.en.thread.answerPending)).toBeInTheDocument();
  });
});

/**
 * Every provider answers in Markdown, and the thread used to print it
 * verbatim — literal asterisks and fences in the one surface read mid-call.
 */
describe("AskBubble markdown", () => {
  it("renders an answer's markdown instead of printing its syntax", () => {
    installFakeApi();
    const row = {
      ...COMPLETED,
      answer: "**What matters:**\n\n```ts\nconst sum = 1;\n```",
    } satisfies AskThreadRow;
    const { container } = renderWithProviders(<AskBubble row={row} focused={false} locale="en" />);

    expect(container.querySelector("strong")).toHaveTextContent("What matters:");
    expect(container.querySelector("pre code")).toHaveTextContent("const sum = 1;");
    expect(container).not.toHaveTextContent("**");
    expect(container).not.toHaveTextContent("```");
  });

  /**
   * A model's answer is untrusted input rendered in a privileged renderer.
   * `react-markdown` escapes embedded HTML by default, and that default is the
   * boundary — this fails the day someone adds `rehype-raw` to "fix" a table.
   */
  it("never turns HTML inside an answer into live elements", () => {
    installFakeApi();
    const row = {
      ...COMPLETED,
      answer: 'Look: <img src="x" onerror="alert(1)"> and <script>alert(2)</script>',
    } satisfies AskThreadRow;
    const { container } = renderWithProviders(<AskBubble row={row} focused={false} locale="en" />);

    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
  });
});

/**
 * The roadmap's *Privacy boundary*: "Source badges in the answer make the
 * material used visible after the fact." These assert the badges report the
 * durable record rather than inferring anything from the answer's wording.
 */
describe("AskBubble source badges", () => {
  const sources = { name: messages.en.thread.sourcesLabel };
  const withMode = (mode: "context" | "general", extra: Partial<AskThreadRow> = {}) =>
    ({ ...COMPLETED, mode, ...extra }) satisfies AskThreadRow;

  it("reports the call and the profile for a context ask", () => {
    installFakeApi();
    renderWithProviders(<AskBubble row={withMode("context")} focused={false} locale="en" />);

    const badges = screen.getByRole("list", sources);
    expect(badges).toHaveTextContent(messages.en.thread.sourceLiveCall);
    expect(badges).toHaveTextContent(messages.en.thread.sourceProfile);
    expect(badges).not.toHaveTextContent(messages.en.thread.sourceGeneral);
  });

  it("reports a general ask as having used nothing but the question", () => {
    installFakeApi();
    renderWithProviders(<AskBubble row={withMode("general")} focused={false} locale="en" />);

    const badges = screen.getByRole("list", sources);
    expect(badges).toHaveTextContent(messages.en.thread.sourceGeneral);
    expect(badges).not.toHaveTextContent(messages.en.thread.sourceLiveCall);
    expect(badges).not.toHaveTextContent(messages.en.thread.sourceProfile);
  });

  it("reports the screen only when the ask actually carried one", () => {
    installFakeApi();
    const vision = withMode("general", {
      attachedScreenshot: { imageRef: "screenshots/a.png", t: 1 },
    });
    renderWithProviders(<AskBubble row={vision} focused={false} locale="en" />);
    expect(screen.getByRole("list", sources)).toHaveTextContent(messages.en.thread.sourceScreen);
  });

  /**
   * `analyze-screen` sends the profile's instructions but never its notes,
   * checklist or history (`ask-session.ts` now records `sources.profile`
   * from `policy.profileMaterial`). The badge row must show Screen only —
   * showing Profile here would claim material that never travelled.
   */
  it("shows the Screen badge only for an analyze-screen answer with sources.profile false", () => {
    installFakeApi();
    const row = {
      ...COMPLETED,
      attachedScreenshot: { imageRef: "screenshots/a.png", t: 1 },
      sources: { profile: false, transcript: "none", image: true },
    } satisfies AskThreadRow;
    renderWithProviders(<AskBubble row={row} focused={false} locale="en" />);

    const badges = screen.getByRole("list", sources);
    expect(badges).toHaveTextContent(messages.en.thread.sourceScreen);
    expect(badges).not.toHaveTextContent(messages.en.thread.sourceProfile);
    expect(badges).not.toHaveTextContent(messages.en.thread.sourceLiveCall);
    expect(badges).not.toHaveTextContent(messages.en.thread.sourceGeneral);
  });

  it("does not report a screen for an ask that carried none", () => {
    installFakeApi();
    renderWithProviders(<AskBubble row={withMode("general")} focused={false} locale="en" />);
    expect(screen.getByRole("list", sources)).not.toHaveTextContent(
      messages.en.thread.sourceScreen,
    );
  });

  /**
   * "We did not record it" and "it used nothing" are different claims, and a
   * badge may only ever make the second one. An Ask logged before `mode`
   * existed must therefore stay silent rather than default to `General`.
   */
  it("says nothing at all for an ask logged before the mode was recorded", () => {
    installFakeApi();
    renderWithProviders(<AskBubble row={COMPLETED} focused={false} locale="en" />);

    expect(screen.queryByRole("list", sources)).not.toBeInTheDocument();
  });

  it("says nothing while the answer is still pending — there is no request to report yet", () => {
    installFakeApi();
    renderWithProviders(
      <AskBubble row={{ ...PENDING, mode: "context" }} focused={false} locale="en" />,
    );

    expect(screen.queryByRole("list", sources)).not.toBeInTheDocument();
  });

  it("derives badges from sources when present: analyze-screen shows Screen and Profile only", () => {
    installFakeApi();
    renderWithProviders(
      <AskBubble
        row={{
          kind: "ask",
          t: 1,
          question: null,
          answer: "a",
          action: "analyze-screen",
          sources: { profile: true, transcript: "none", image: true },
          attachedScreenshot: { imageRef: "screenshots/x.png", t: 1 },
        }}
        focused={false}
        locale="en"
      />,
    );
    const badges = screen.getByRole("list", sources);
    expect(
      within(badges)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([messages.en.thread.sourceScreen, messages.en.thread.sourceProfile]);
  });

  it("keeps the legacy mode mapping when sources are absent", () => {
    installFakeApi();
    renderWithProviders(
      <AskBubble
        row={{ kind: "ask", t: 1, question: "q", answer: "a", mode: "context" }}
        focused={false}
        locale="en"
      />,
    );
    const badges = screen.getByRole("list", sources);
    expect(
      within(badges)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([messages.en.thread.sourceLiveCall, messages.en.thread.sourceProfile]);
  });
});

/**
 * The control that requests the additional reasoning behind an answer
 * (spec 2026-09-11 §5.2). Its four conditions guard against the likeliest
 * defect: the answer must be complete, evidenced and not itself an
 * explanation, and it must not already carry one.
 */
describe("AskBubble explain", () => {
  const EXPLAIN_BASE = {
    kind: "ask",
    t: 1,
    question: "q",
    answer: "a",
    askId: "a1",
    evidenceRef: "evidence/a1.json",
    action: "ask",
  } satisfies AskThreadRow;

  it("offers Explain solution only for a completed, evidenced, non-explain row without an explanation", () => {
    installFakeApi();
    const onExplain = vi.fn();
    const { unmount: unmount1 } = renderWithProviders(
      <AskBubble row={EXPLAIN_BASE} focused={false} locale="en" onExplain={onExplain} />,
    );
    fireEvent.click(screen.getByRole("button", { name: messages.en.thread.explainSolution }));
    expect(onExplain).toHaveBeenCalledWith("a1");
    unmount1();

    const { unmount: unmount2 } = renderWithProviders(
      <AskBubble
        row={{ ...EXPLAIN_BASE, explanation: { text: "because", t: 2 } }}
        focused={false}
        locale="en"
        onExplain={onExplain}
      />,
    );
    expect(screen.queryByRole("button", { name: messages.en.thread.explainSolution })).toBeNull();
    expect(screen.getByText("because")).toBeInTheDocument();
    unmount2();

    renderWithProviders(
      <AskBubble
        row={{ ...EXPLAIN_BASE, evidenceRef: undefined }}
        focused={false}
        locale="en"
        onExplain={onExplain}
      />,
    );
    expect(screen.queryByRole("button", { name: messages.en.thread.explainSolution })).toBeNull();
  });

  it("shows explainUnavailable in the explanation slot when explanationFailed, and hides the control", () => {
    installFakeApi();
    renderWithProviders(
      <AskBubble
        row={EXPLAIN_BASE}
        focused={false}
        locale="en"
        onExplain={vi.fn()}
        explanationFailed
      />,
    );
    expect(screen.getByText(messages.en.thread.explainUnavailable)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: messages.en.thread.explainSolution })).toBeNull();
  });

  it("shows the specific explanationFailedMessage instead of the generic explainUnavailable", () => {
    installFakeApi();
    renderWithProviders(
      <AskBubble
        row={EXPLAIN_BASE}
        focused={false}
        locale="en"
        onExplain={vi.fn()}
        explanationFailed
        explanationFailedMessage="The original screenshot is no longer available."
      />,
    );
    expect(screen.getByText("The original screenshot is no longer available.")).toBeInTheDocument();
    expect(screen.queryByText(messages.en.thread.explainUnavailable)).toBeNull();
  });

  it("renders a pending explanation block while it streams", () => {
    installFakeApi();
    renderWithProviders(
      <AskBubble
        row={{ kind: "ask", t: 1, question: "q", answer: "a", askId: "a1", evidenceRef: "e" }}
        focused={false}
        locale="en"
        pendingExplanation="partial"
      />,
    );
    expect(screen.getByText("partial")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: messages.en.thread.explainSolution })).toBeNull();
  });
});

/**
 * A failed attempt (composer cleanup plan, PR 1, decision 3): a status line
 * by kind, the stage underneath it, no badges, no Explain, not navigable.
 */
describe("AskBubble outcome rows", () => {
  const OUTCOME_BASE = {
    kind: "ask",
    t: 1,
    question: "what is D22?",
    answer: "",
  } satisfies Pick<AskThreadRow, "kind" | "t" | "question" | "answer">;

  it("renders the refused status with its reason and the request stage", () => {
    installFakeApi();
    const row = {
      ...OUTCOME_BASE,
      outcome: { kind: "refused", phase: "request", message: "This profile is confidential." },
    } satisfies AskThreadRow;
    renderWithProviders(<AskBubble row={row} focused={false} locale="en" />);

    expect(screen.getByText(/not sent.*confidential/i)).toBeInTheDocument();
    expect(screen.getByText(messages.en.thread.outcomeStage.request)).toBeInTheDocument();
  });

  it("renders the generic error status and the answer stage, never the provider's raw message", () => {
    installFakeApi();
    const row = {
      ...OUTCOME_BASE,
      outcome: { kind: "error", phase: "answer" },
    } satisfies AskThreadRow;
    renderWithProviders(<AskBubble row={row} focused={false} locale="en" />);

    expect(screen.getByText(messages.en.thread.outcomeError)).toBeInTheDocument();
    expect(screen.getByText(messages.en.thread.outcomeStage.answer)).toBeInTheDocument();
  });

  it("renders the cancelled status and the save stage", () => {
    installFakeApi();
    const row = {
      ...OUTCOME_BASE,
      outcome: { kind: "cancelled", phase: "save" },
    } satisfies AskThreadRow;
    renderWithProviders(<AskBubble row={row} focused={false} locale="en" />);

    expect(screen.getByText(messages.en.thread.outcomeCancelled)).toBeInTheDocument();
    expect(screen.getByText(messages.en.thread.outcomeStage.save)).toBeInTheDocument();
  });

  it("offers no source badges and no Explain control on an outcome row", () => {
    installFakeApi();
    const row = {
      ...OUTCOME_BASE,
      mode: "context",
      askId: "a1",
      evidenceRef: "evidence/a1.json",
      outcome: { kind: "error", phase: "request" },
    } satisfies AskThreadRow;
    renderWithProviders(<AskBubble row={row} focused={false} locale="en" onExplain={vi.fn()} />);

    expect(screen.queryByRole("list", { name: messages.en.thread.sourcesLabel })).toBeNull();
    expect(screen.queryByRole("button", { name: messages.en.thread.explainSolution })).toBeNull();
  });

  it("marks an outcome row as data-completed=false — it is never navigable", () => {
    installFakeApi();
    const row = {
      ...OUTCOME_BASE,
      outcome: { kind: "cancelled", phase: "answer" },
    } satisfies AskThreadRow;
    const { container } = renderWithProviders(<AskBubble row={row} focused={false} locale="en" />);
    expect(container.querySelector('[data-completed="false"]')).toBeInTheDocument();
  });
});

/**
 * The pending row's own extra controls (composer cleanup plan, PR 1, 1.3) —
 * `thread-tab.tsx` synthesizes these props only for the in-flight row, never
 * for a durable one.
 */
describe("AskBubble pending row controls", () => {
  it("renders Cancel under the waiting line, and clicking it calls onCancel", () => {
    installFakeApi();
    const onCancel = vi.fn();
    renderWithProviders(
      <AskBubble row={PENDING} focused={false} locale="en" onCancel={onCancel} />,
    );

    expect(screen.getByText(/waiting for an answer/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: askT.cancelRun }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("renders the searching line while a tool call is in flight", () => {
    installFakeApi();
    renderWithProviders(<AskBubble row={PENDING} focused={false} locale="en" searching />);

    expect(screen.getByText(askT.toolCallNotice)).toBeInTheDocument();
  });

  it("does not render Cancel or searching when neither prop is given", () => {
    installFakeApi();
    renderWithProviders(<AskBubble row={PENDING} focused={false} locale="en" />);

    expect(screen.queryByRole("button", { name: askT.cancelRun })).toBeNull();
    expect(screen.queryByText(askT.toolCallNotice)).toBeNull();
  });

  it("renders the pending-speech decision buttons instead of Cancel when decision is set", () => {
    installFakeApi();
    const onResolvePending = vi.fn();
    renderWithProviders(
      <AskBubble
        row={PENDING}
        focused={false}
        locale="en"
        onCancel={vi.fn()}
        onResolvePending={onResolvePending}
        decision={{ pendingSegments: 2, reason: "2 pending" }}
      />,
    );

    expect(screen.getByRole("button", { name: askT.keepWaiting })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: askT.answerNow })).toBeInTheDocument();
    // `askT.cancel` and `askT.cancelRun` share the same "Cancel" text, so the
    // proof that this is the decision's own cancel button, not the plain
    // Cancel-a-run one, is that there is exactly one "Cancel"-named button —
    // the decision replaces the run-cancel button rather than joining it.
    expect(screen.getAllByRole("button", { name: askT.cancel })).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: askT.answerNow }));
    expect(onResolvePending).toHaveBeenCalledWith("proceed");
  });
});

describe("AskBubble row label", () => {
  it("labels a no-text row by its action", () => {
    installFakeApi();
    renderWithProviders(
      <AskBubble
        row={{ kind: "ask", t: 1, question: null, answer: "a", action: "analyze-screen" }}
        focused={false}
        locale="en"
      />,
    );
    expect(screen.getByText(t.analyzeScreenRow)).toBeInTheDocument();
  });
});
