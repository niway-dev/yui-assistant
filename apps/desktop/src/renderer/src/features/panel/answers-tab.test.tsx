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

/**
 * Verbatim copy of `ASK_ABOUT_THE_CALL_INSTRUCTION`
 * (`src/main/ai/ask-session.ts`) — the exact text main substitutes into a
 * no-text ask's stored `question` when nobody typed one. This fixture has to
 * match main's constant precisely: it is standing in for what a real no-text
 * ask actually persists, and a drift here would make this suite exercise a
 * question this component would in fact treat as a normal, typed one.
 */
const ASK_ABOUT_THE_CALL_INSTRUCTION =
  "Answer the most recent question directed at me in this conversation, using my material. " +
  "If nobody has asked me anything, say so in one line rather than inventing a question.";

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

/** A shortcut-driven ask: nobody typed anything, so main substituted its own instruction. */
const NO_TEXT_ASK = {
  t: 60_000,
  kind: "ask",
  question: ASK_ABOUT_THE_CALL_INSTRUCTION,
  answer: "Nobody has asked you anything yet in this call.",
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
   * The point of this whole component: a no-text ask's stored `question` is
   * the instruction main substituted, and the person never typed it —
   * showing it back to them reads as the app talking to itself. Written so
   * it cannot pass vacuously: the row's answer is asserted present *first*,
   * which fails on an empty list or a row that didn't render — only then is
   * the instruction's absence asserted.
   */
  it("labels a no-text ask with panel.aboutTheCall instead of showing the instruction it was stored with", () => {
    renderAnswersTab([NO_TEXT_ASK]);

    const row = screen.getByTestId("answers-row");
    expect(row).toHaveTextContent(NO_TEXT_ASK.answer);
    expect(row).toHaveTextContent(t.aboutTheCall);
    expect(row).not.toHaveTextContent(ASK_ABOUT_THE_CALL_INSTRUCTION);
    expect(screen.queryByText(ASK_ABOUT_THE_CALL_INSTRUCTION)).not.toBeInTheDocument();
  });

  it("still shows a typed question that happens to share the instruction's opening words", () => {
    const typedButSimilar = {
      t: 12_000,
      kind: "ask",
      question: "Answer the most recent question directed at me — what was the deadline again?",
      answer: "next Friday",
    } as const;

    renderAnswersTab([typedButSimilar]);

    const row = screen.getByTestId("answers-row");
    expect(row).toHaveTextContent(typedButSimilar.question);
    expect(screen.queryByText(t.aboutTheCall)).not.toBeInTheDocument();
  });

  it("shows panel.answersEmpty, not panel.comingSoon, when nothing has been asked", () => {
    renderAnswersTab([SPEECH]);

    expect(screen.getByText(t.answersEmpty)).toBeInTheDocument();
    expect(screen.queryByText(t.comingSoon)).not.toBeInTheDocument();
    expect(screen.queryByTestId("answers-row")).not.toBeInTheDocument();
  });
});
