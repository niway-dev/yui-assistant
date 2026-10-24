import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { formatClockTime } from "./format-clock-time";
import { PartNotice } from "./part-notice";
import { ThreadTestProviders } from "./test-thread-render";
import { threadToText } from "./thread-transcript";

describe("PartNotice (ADR-0083)", () => {
  it("marks where a resumed call's next part begins, with the wall-clock time it resumed", () => {
    installFakeApi();
    const t = new Date(2026, 9, 24, 13, 40).getTime();
    render(
      <ThreadTestProviders>
        <PartNotice row={{ kind: "part", index: 1, t }} />
      </ThreadTestProviders>,
    );
    expect(screen.getByText(`Part 2 · resumed ${formatClockTime("en", t)}`)).toBeInTheDocument();
  });

  it("puts the separator in a copied transcript, so two parts never read as one stretch", () => {
    const text = threadToText(
      [
        { kind: "speech", t: 1_000, speaker: "them", text: "Before." },
        { kind: "part", t: 50_000, index: 1 },
        { kind: "speech", t: 50_100, speaker: "them", text: "After." },
      ],
      "en",
      {
        me: "Me",
        them: "Them",
        assistant: "Yui",
        aboutTheCall: "About the call",
        screenshot: "Screenshot",
        recap: "Recap",
        part: (index) => `Part ${index + 1}`,
      },
    );
    expect(text.split("\n\n")[1]).toBe("— Part 2 —");
  });
});
