import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GapNotice } from "./gap-notice";
import { installFakeApi } from "@renderer/test/fake-api";
import { ThreadTestProviders } from "./test-thread-render";

describe("GapNotice (ADR-0037)", () => {
  it("says how much of whose audio was not transcribed, and why", () => {
    installFakeApi();
    render(
      <ThreadTestProviders>
        <GapNotice
          row={{ kind: "gap", channel: "system", durationMs: 12_000, reason: "engine-down", t: 1 }}
        />
        <GapNotice
          row={{ kind: "gap", channel: "mic", durationMs: 400, reason: "input-lost", t: 2 }}
        />
      </ThreadTestProviders>,
    );
    expect(
      screen.getByText("12 s of their audio not transcribed (transcription was down)"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("1 s of your audio not transcribed (the input disconnected)"),
    ).toBeInTheDocument();
  });
});
