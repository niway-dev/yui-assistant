import type { ScreenThreadRow } from "@invisible-assistant/overlay-core/thread-view";
import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { formatClockTime } from "./format-clock-time";
import { ScreenshotThumbnail } from "./screenshot-thumbnail";

/** A fixed, readable moment: 2026-09-10 01:26 PM local. */
const AT = new Date(2026, 8, 10, 13, 26).getTime();
const ROW: ScreenThreadRow = { kind: "screen", imageRef: "screenshots/shot-1.png", t: 1 };

describe("ScreenshotThumbnail", () => {
  it("shows a loading state, then the fetched image — never the raw imageRef path as a src", async () => {
    installFakeApi();
    renderWithProviders(<ScreenshotThumbnail row={ROW} locale="en" />);

    expect(screen.getByText(/loading/i)).toBeInTheDocument();

    const img = await screen.findByRole("img");
    expect(img.getAttribute("src")).toMatch(/^data:image\/png;base64,/);
    expect(img.getAttribute("src")).not.toContain(ROW.imageRef);
  });

  it("shows a caption when the row has one", async () => {
    installFakeApi();
    renderWithProviders(<ScreenshotThumbnail row={{ ...ROW, caption: "slide 3" }} locale="en" />);
    await waitFor(() => expect(screen.getByRole("img")).toBeInTheDocument());
    expect(screen.getByText("slide 3")).toBeInTheDocument();
  });

  it("shows an unavailable fallback when the main process cannot read the file", async () => {
    installFakeApi();
    // Override getScreenshot to simulate a missing file, mirroring
    // readScreenshotAsDataUrl's real "null for anything it can't read" contract.
    window.api.thread.getScreenshot = async () => null;
    renderWithProviders(<ScreenshotThumbnail row={ROW} locale="en" />);

    expect(await screen.findByText(/unavailable/i)).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});

/**
 * A screenshot is something a person did, and the thread used to render it as
 * a bare image with nothing saying so — no author, no time, no word for what
 * kind of row it is.
 */
describe("attribution", () => {
  it("says you took it, when, and that it is a screenshot", async () => {
    installFakeApi();
    renderWithProviders(<ScreenshotThumbnail row={{ ...ROW, t: AT }} locale="en" />);

    await waitFor(() => expect(screen.getByRole("img")).toBeInTheDocument());
    expect(screen.getByText(messages.en.thread.speakerMe)).toBeInTheDocument();
    expect(screen.getByText(messages.en.thread.screenshotLabel)).toBeInTheDocument();
    expect(screen.getByText(formatClockTime("en", AT))).toBeInTheDocument();
  });
});
