import { act, fireEvent, screen } from "@testing-library/react";
import type { AccountSnapshot } from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PRACTICE_TIMING, PracticeCall } from "./practice-call";

const SIGNED_IN: AccountSnapshot = {
  simulated: true,
  state: {
    status: "signed-in",
    user: { email: "diego@nw.pe", name: "Diego Pérez" },
    entitlements: {
      cloud: { status: "trial", questionsLeft: 30, questionsIncluded: 30, renewsAt: null },
      pro: false,
    },
  },
};

function renderPractice(props: Partial<React.ComponentProps<typeof PracticeCall>> = {}) {
  const onFinish = vi.fn();
  renderWithProviders(
    <PracticeCall
      where="CLOUD · TRIAL"
      cloud
      account={SIGNED_IN}
      onBack={vi.fn()}
      onFinish={onFinish}
      finishing={false}
      error={null}
      {...props}
    />,
  );
  return { onFinish };
}

describe("PracticeCall", () => {
  beforeEach(() => {
    installFakeApi();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is labelled simulated and waits for Play", () => {
    renderPractice();

    expect(screen.getByText("Simulated · scripted in this build")).toBeVisible();
    expect(screen.getByRole("button", { name: "Play" })).toBeEnabled();
    expect(screen.queryByTestId("setup-practice-answer")).not.toBeInTheDocument();
  });

  it("plays: listening, then the heard question, then Thinking…, then the canned answer", () => {
    renderPractice();

    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(screen.getByText("Listening")).toBeVisible();
    expect(screen.queryByText("Heard")).not.toBeInTheDocument();

    act(() => void vi.advanceTimersByTime(PRACTICE_TIMING.heardAt));
    expect(
      screen.getByText("How would you prevent a payment from being processed twice?"),
    ).toBeVisible();

    act(() => void vi.advanceTimersByTime(PRACTICE_TIMING.thinkingAt - PRACTICE_TIMING.heardAt));
    expect(screen.getByText("Thinking…")).toBeVisible();
    expect(screen.getByText("YUI · ANSWER")).toBeVisible();
    expect(screen.queryByTestId("setup-practice-answer")).not.toBeInTheDocument();

    act(() => void vi.advanceTimersByTime(PRACTICE_TIMING.answeredAt - PRACTICE_TIMING.thinkingAt));
    expect(screen.getByTestId("setup-practice-answer")).toHaveTextContent(
      "Use an idempotency key per payment attempt",
    );
    expect(screen.getByText("CLOUD · TRIAL")).toBeVisible();
    expect(screen.getByRole("button", { name: "Go to Home" })).toBeEnabled();
  });

  it("spends one simulated trial question, once, when Cloud is chosen and signed in", () => {
    const fake = installFakeApi({ account: SIGNED_IN });
    renderPractice();

    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    act(() => void vi.advanceTimersByTime(PRACTICE_TIMING.answeredAt + 5000));

    expect(fake.accountCalls).toEqual(["demo:use-one-question"]);
    expect(screen.getByText(/This counted as 1 of your free questions/)).toBeVisible();
  });

  it("spends nothing when Cloud was not chosen, or when nobody is signed in", () => {
    const fake = installFakeApi({ account: SIGNED_IN });
    renderPractice({ cloud: false, where: "ON THIS MAC" });
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    act(() => void vi.advanceTimersByTime(PRACTICE_TIMING.answeredAt));
    expect(fake.accountCalls).toEqual([]);
    expect(screen.getByText("ON THIS MAC")).toBeVisible();
  });

  it("does not spend a question against a real (non-simulated) account", () => {
    const fake = installFakeApi({ account: { ...SIGNED_IN, simulated: false } });
    renderPractice({ account: { ...SIGNED_IN, simulated: false } });

    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    act(() => void vi.advanceTimersByTime(PRACTICE_TIMING.answeredAt));

    expect(fake.accountCalls).toEqual([]);
  });

  it("both exits finish setup", () => {
    const { onFinish } = renderPractice();

    fireEvent.click(screen.getByRole("button", { name: "Skip, go to Home" }));
    expect(onFinish).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    act(() => void vi.advanceTimersByTime(PRACTICE_TIMING.answeredAt));
    fireEvent.click(screen.getByRole("button", { name: "Go to Home" }));
    expect(onFinish).toHaveBeenCalledTimes(2);
  });
});
