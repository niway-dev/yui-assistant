import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import type { SessionEvent } from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { AnswersTab } from "./answers-tab";

/** `renderWithProviders` always renders in `en` — read the copy through the
 * same catalog the component does, so a wording change cannot leave a stale
 * test passing. */
const t = messages.en.panel;

const SPEECH = {
  t: 1_000,
  kind: "speech",
  speaker: "them",
  text: "so, about the migration",
} as const;

const EARLIER_TYPED_ASK = {
  t: 25_000,
  kind: "ask",
  question: "what is D22?",
  answer: "the length-based cut",
} as const;

const LATER_TYPED_ASK = {
  t: 90_000,
  kind: "ask",
  question: "and D23?",
  answer: "the retry budget",
} as const;

/** A shortcut-driven ask: nobody typed anything, so the durable event records `question: null`. */
const NO_TEXT_ASK = {
  t: 60_000,
  kind: "ask",
  question: null,
  answer: "Nobody has asked you anything yet in this call.",
} as const;

/** A no-text ask whose action was recorded as `analyze-screen`. */
const NO_TEXT_ANALYZE_SCREEN_ASK = {
  t: 61_000,
  kind: "ask",
  question: null,
  answer: "the slide shows Q3 revenue",
  action: "analyze-screen",
} as const;

function renderAnswersTab(events: readonly SessionEvent[]): void {
  installFakeApi();
  renderWithProviders(<AnswersTab events={events} />);
}

describe("AnswersTab", () => {
  it("lists every ask event, in chronological order, showing what was asked and what came back", () => {
    // Deliberately out of order in the array, and mixed with a non-ask event —
    // filtering and ordering both have to hold.
    renderAnswersTab([LATER_TYPED_ASK, SPEECH, EARLIER_TYPED_ASK]);

    const rows = screen.getAllByTestId("answers-row");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(EARLIER_TYPED_ASK.question);
    expect(rows[0]).toHaveTextContent(EARLIER_TYPED_ASK.answer);
    expect(rows[1]).toHaveTextContent(LATER_TYPED_ASK.question);
    expect(rows[1]).toHaveTextContent(LATER_TYPED_ASK.answer);
  });

  /**
   * The point of this whole component: a no-text ask's durable event carries
   * `question: null`, and this tab must render that as `panel.aboutTheCall`
   * rather than anything else. Written so it cannot pass vacuously: the
   * row's answer is asserted present *first*, which fails on an empty list
   * or a row that didn't render — only then is the label asserted.
   */
  it("labels a no-text ask (question: null) with panel.aboutTheCall", () => {
    renderAnswersTab([NO_TEXT_ASK]);

    const row = screen.getByTestId("answers-row");
    expect(row).toHaveTextContent(NO_TEXT_ASK.answer);
    expect(row).toHaveTextContent(t.aboutTheCall);
  });

  it("labels a no-text ask with the recorded action's row label", () => {
    renderAnswersTab([NO_TEXT_ANALYZE_SCREEN_ASK]);

    const row = screen.getByTestId("answers-row");
    expect(row).toHaveTextContent(NO_TEXT_ANALYZE_SCREEN_ASK.answer);
    expect(row).toHaveTextContent(t.analyzeScreenRow);
  });

  it("still shows a typed question that happens to open with similar words to the about-the-call label", () => {
    const typedButSimilar = {
      t: 12_000,
      kind: "ask",
      question: "About the call — what was the deadline again?",
      answer: "next Friday",
    } as const;

    renderAnswersTab([typedButSimilar]);

    const row = screen.getByTestId("answers-row");
    expect(row).toHaveTextContent(typedButSimilar.question);
  });

  it("renders an explanation under its answer, with the explanationLabel heading", () => {
    const askWithId = { ...EARLIER_TYPED_ASK, askId: "a1" } as const;
    const explanationEvent = {
      t: 26_000,
      kind: "explanation",
      explanationId: "e1",
      parentAskId: "a1",
      text: "because of the retry budget",
      modelId: "m1",
    } as const;

    renderAnswersTab([askWithId, explanationEvent]);

    const row = screen.getByTestId("answers-row");
    expect(row).toHaveTextContent(messages.en.thread.explanationLabel);
    expect(row).toHaveTextContent(explanationEvent.text);
  });

  it("shows panel.answersEmpty, not panel.comingSoon, when nothing has been asked", () => {
    renderAnswersTab([SPEECH]);

    expect(screen.getByText(t.answersEmpty)).toBeInTheDocument();
    expect(screen.queryByText(t.comingSoon)).not.toBeInTheDocument();
    expect(screen.queryByTestId("answers-row")).not.toBeInTheDocument();
  });

  /**
   * A row with `outcome` is a failed attempt, not an answer (composer
   * cleanup plan, PR 1) — it belongs to the Thread tab, not here.
   */
  it("excludes a failed attempt from the list, counting only real answers", () => {
    const failed = {
      t: 40_000,
      kind: "ask",
      question: "what is D24?",
      answer: "",
      outcome: { kind: "error", phase: "answer" },
    } as const;

    renderAnswersTab([EARLIER_TYPED_ASK, failed]);

    const rows = screen.getAllByTestId("answers-row");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent(EARLIER_TYPED_ASK.question);
    expect(screen.queryByText("what is D24?")).not.toBeInTheDocument();
  });

  it("shows panel.answersEmpty when only failed attempts exist", () => {
    const failed = {
      t: 40_000,
      kind: "ask",
      question: "what is D24?",
      answer: "",
      outcome: { kind: "cancelled", phase: "answer" },
    } as const;

    renderAnswersTab([failed]);

    expect(screen.getByText(t.answersEmpty)).toBeInTheDocument();
    expect(screen.queryByTestId("answers-row")).not.toBeInTheDocument();
  });

  /** ADR-0032 / spec open question 4: kept text is listed, labelled as interrupted. */
  it("lists an interrupted answer with its text and an Interrupted label", () => {
    const interrupted = {
      t: 40_000,
      kind: "ask",
      question: "what is D24?",
      answer: "The length-based",
      outcome: { kind: "interrupted", phase: "answer", cause: "user" },
    } as const;

    renderAnswersTab([EARLIER_TYPED_ASK, interrupted]);

    const rows = screen.getAllByTestId("answers-row");
    expect(rows).toHaveLength(2);
    expect(rows[1]).toHaveTextContent("The length-based");
    expect(rows[1]).toHaveTextContent(t.answerInterrupted);
    expect(rows[0]).not.toHaveTextContent(t.answerInterrupted);
  });
});
