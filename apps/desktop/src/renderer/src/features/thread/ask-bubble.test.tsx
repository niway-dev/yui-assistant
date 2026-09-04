import type { AskThreadRow } from "@invisible-assistant/overlay-core/thread-view";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { AskBubble } from "./ask-bubble";

const COMPLETED: AskThreadRow = {
  kind: "ask",
  question: "what is D22?",
  answer: "the length-based cut",
  t: 1,
};

const PENDING: AskThreadRow = { kind: "ask", question: "what is D23?", answer: "", t: 2 };

describe("AskBubble", () => {
  it("renders the question and the answer for a completed ask", () => {
    installFakeApi();
    renderWithProviders(<AskBubble row={COMPLETED} focused={false} />);
    expect(screen.getByText(COMPLETED.question)).toBeInTheDocument();
    expect(screen.getByText(COMPLETED.answer)).toBeInTheDocument();
  });

  it("marks a completed ask as data-completed=true", () => {
    installFakeApi();
    const { container } = renderWithProviders(<AskBubble row={COMPLETED} focused={false} />);
    expect(container.querySelector('[data-completed="true"]')).toBeInTheDocument();
  });

  it("renders a pending placeholder, never a blank answer, for an empty-string answer", () => {
    installFakeApi();
    const { container } = renderWithProviders(<AskBubble row={PENDING} focused={false} />);
    expect(screen.getByText(/waiting for an answer/i)).toBeInTheDocument();
    // The "answer" paragraph variant never renders for a pending ask — only
    // the "pending" placeholder paragraph does.
    expect(container.querySelectorAll("p")).toHaveLength(2); // question + pending placeholder
  });

  it("marks a pending ask as data-completed=false", () => {
    installFakeApi();
    const { container } = renderWithProviders(<AskBubble row={PENDING} focused={false} />);
    expect(container.querySelector('[data-completed="false"]')).toBeInTheDocument();
  });

  it("renders the attached screenshot when present", async () => {
    installFakeApi();
    renderWithProviders(
      <AskBubble
        row={{ ...COMPLETED, attachedScreenshot: { imageRef: "screenshots/a.png", t: 0 } }}
        focused={false}
      />,
    );
    expect(await screen.findByRole("img")).toBeInTheDocument();
  });

  it("renders no screenshot figure when none is attached", () => {
    installFakeApi();
    renderWithProviders(<AskBubble row={COMPLETED} focused={false} />);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.queryByText(/loading screenshot/i)).not.toBeInTheDocument();
  });

  it("reflects the focused prop via data-focused", () => {
    installFakeApi();
    const unfocused = renderWithProviders(<AskBubble row={COMPLETED} focused={false} />);
    expect(unfocused.container.querySelector('[data-focused="false"]')).toBeInTheDocument();

    const focused = renderWithProviders(<AskBubble row={COMPLETED} focused={true} />);
    expect(focused.container.querySelector('[data-focused="true"]')).toBeInTheDocument();
  });
});
