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
  // wraps every component in SettingsProvider/I18nRoot, which do.
  beforeEach(() => {
    installFakeApi();
  });

  it("labels a them turn distinctly from a me turn", () => {
    renderWithProviders(<SpeechBubble row={THEM_ROW} />);
    expect(screen.getByText("Them")).toBeInTheDocument();
    expect(screen.getByText(THEM_ROW.text)).toBeInTheDocument();
  });

  it("labels a me turn", () => {
    renderWithProviders(<SpeechBubble row={{ ...THEM_ROW, speaker: "me" }} />);
    expect(screen.getByText("Me")).toBeInTheDocument();
  });

  it("shows no echo notice for an ordinary turn", () => {
    renderWithProviders(<SpeechBubble row={THEM_ROW} />);
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("shows a non-fatal echo notice when the row is flagged", () => {
    renderWithProviders(<SpeechBubble row={{ ...THEM_ROW, echo: true }} />);
    expect(screen.getByRole("note")).toHaveTextContent(/echo/i);
  });

  it("exposes a stable data-row-key derived from startedAt", () => {
    const { container } = renderWithProviders(<SpeechBubble row={THEM_ROW} />);
    expect(container.querySelector('[data-row-key="speech-1"]')).toBeInTheDocument();
  });
});
