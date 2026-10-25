import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it } from "vitest";
import { CONTINUE_MANUAL_WINDOW_MS, MAX_PARTS, type SessionSummary } from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { CallPage } from "./call-page";

function call(over: Partial<SessionSummary> = {}): SessionSummary {
  return {
    sessionId: "c1",
    profileSlug: "acme",
    startedAt: Date.now() - 5 * 60 * 60_000,
    endedAt: Date.now() - 3 * 60 * 60_000,
    digest: { status: "complete", attempts: 1 },
    ...over,
  };
}

function renderCall(summary: SessionSummary) {
  renderWithProviders(
    <CallPage
      call={summary}
      backLabel="Not in a thread"
      thread={undefined}
      threads={[]}
      profiles={[]}
      callProps={{
        onOpen: () => {},
        busy: () => false,
        onGenerateDigest: () => {},
        onResummarize: () => {},
        bulkProgress: null,
      }}
      onBack={() => {}}
    />,
  );
}

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
});

describe("the call page's way back into a call (ADR-0083)", () => {
  it("offers Continue call for a call that ended 3 h ago, and continues it", async () => {
    const user = userEvent.setup();
    const summary = call();
    const state = installFakeApi({ sessionHistory: [summary] });
    renderCall(summary);

    await user.click(await screen.findByRole("button", { name: "Continue call" }));

    await waitFor(() => expect(state.sessionContinueCalls).toEqual(["c1"]));
    expect(screen.queryByRole("button", { name: "New call with this profile" })).toBeNull();
  });

  it("offers New call with this profile once 24 h have passed, starting a fresh call on it", async () => {
    const user = userEvent.setup();
    const summary = call({ endedAt: Date.now() - CONTINUE_MANUAL_WINDOW_MS - 60_000 });
    const state = installFakeApi({ sessionHistory: [summary] });
    renderCall(summary);

    await user.click(await screen.findByRole("button", { name: "New call with this profile" }));

    await waitFor(() => expect(state.sessionStarts.map((s) => s.profileSlug)).toEqual(["acme"]));
    expect(state.sessionContinueCalls).toEqual([]);
    expect(screen.queryByRole("button", { name: "Continue call" })).toBeNull();
  });

  it("offers a new call instead when the call already has 10 parts", async () => {
    const parts = Array.from({ length: MAX_PARTS }, (_, index) => ({
      index,
      startedAt: Date.now() - 4 * 60 * 60_000 + index,
      endedAt: Date.now() - 3 * 60 * 60_000,
    }));
    const summary = call({ parts });
    installFakeApi({ sessionHistory: [summary] });
    renderCall(summary);

    expect(
      await screen.findByRole("button", { name: "New call with this profile" }),
    ).toBeInTheDocument();
  });

  it("says why main refused, inline, when another call is running", async () => {
    const user = userEvent.setup();
    const summary = call();
    installFakeApi({
      sessionHistory: [summary],
      continueResult: { ok: false, reason: "another-active" },
    });
    renderCall(summary);

    await user.click(await screen.findByRole("button", { name: "Continue call" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Another call is running. End it before continuing this one.",
    );
  });

  it("offers neither while the call is still running", async () => {
    const summary = call({ endedAt: null });
    installFakeApi({ sessionHistory: [summary] });
    renderCall(summary);

    await screen.findByRole("button", { name: "Delete…" });
    expect(screen.queryByRole("button", { name: "Continue call" })).toBeNull();
    expect(screen.queryByRole("button", { name: "New call with this profile" })).toBeNull();
  });
});
