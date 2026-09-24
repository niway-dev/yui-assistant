import type { SpeechThreadRow } from "@invisible-assistant/overlay-core/thread-view";
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { SpeechBubble } from "./speech-bubble";

const THEM_ROW: SpeechThreadRow = {
  kind: "speech",
  speaker: "them",
  text: "how did the migration go",
  startedAt: 1,
  endedAt: 1,
};

describe("SpeechBubble", () => {
  // SpeechBubble itself never touches window.api, but renderWithProviders
  // wraps every component in I18nRoot over a seeded settings store, which do.
  beforeEach(() => {
    installFakeApi();
  });

  it("labels a them turn distinctly from a me turn", () => {
    renderWithProviders(<SpeechBubble locale="en" row={THEM_ROW} />);
    expect(screen.getByText("Them")).toBeInTheDocument();
    expect(screen.getByText(THEM_ROW.text)).toBeInTheDocument();
  });

  it("labels a me turn", () => {
    renderWithProviders(<SpeechBubble locale="en" row={{ ...THEM_ROW, speaker: "me" }} />);
    expect(screen.getByText("Me")).toBeInTheDocument();
  });

  it("shows no echo notice for an ordinary turn", () => {
    renderWithProviders(<SpeechBubble locale="en" row={THEM_ROW} />);
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("shows a non-fatal echo notice when the row is flagged", () => {
    renderWithProviders(<SpeechBubble locale="en" row={{ ...THEM_ROW, echo: true }} />);
    expect(screen.getByRole("note")).toHaveTextContent(/echo/i);
  });

  it("exposes a stable data-row-key derived from startedAt", () => {
    const { container } = renderWithProviders(<SpeechBubble locale="en" row={THEM_ROW} />);
    expect(container.querySelector('[data-row-key="speech-1"]')).toBeInTheDocument();
  });

  /**
   * Every bubble carries the time its block started, as a clock reading in
   * the machine's own zone and the app's locale — the same form as the
   * "session started" divider, through the same helper. The `<time>` element
   * carries the exact instant for anything that reads the DOM.
   */
  it("shows the block's start time beside the label, with the exact instant on the element", () => {
    const startedAt = Date.UTC(2026, 8, 9, 14, 17, 0);
    const { container } = renderWithProviders(
      <SpeechBubble locale="en" row={{ ...THEM_ROW, startedAt }} />,
    );

    const time = container.querySelector("time");
    expect(time).not.toBeNull();
    expect(time).toHaveAttribute("dateTime", new Date(startedAt).toISOString());
    // The harness renders in `en`; the zone is whatever the test machine's is,
    // so the expectation is built the same way the helper builds the value.
    expect(time).toHaveTextContent(
      new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit" }).format(
        new Date(startedAt),
      ),
    );
  });

  /**
   * The label stays on every bubble, continuation bubbles included: scrolling
   * a long thread, each block identifies its speaker on its own, without
   * relying on the colour of the bar.
   */
  it("keeps the speaker label on a bubble that continues the same speaker", () => {
    renderWithProviders(<SpeechBubble locale="en" row={{ ...THEM_ROW, startedAt: 72_000 }} />);
    expect(screen.getByText("Them")).toBeInTheDocument();
  });
});
