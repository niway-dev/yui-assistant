import { act, fireEvent, screen } from "@testing-library/react";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PRACTICE_TIMING, PracticeCall } from "./practice-call";

function renderPractice(props: Partial<React.ComponentProps<typeof PracticeCall>> = {}) {
  const onFinish = vi.fn();
  renderWithProviders(
    <PracticeCall
      where="CLOUD · TRIAL"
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

  it("spends no trial question, for any mode: nothing counts them yet", () => {
    const fake = installFakeApi();
    renderPractice();

    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    act(() => void vi.advanceTimersByTime(PRACTICE_TIMING.answeredAt + 5000));

    expect(fake.accountCalls).toEqual([]);
    expect(screen.queryByText(/This counted as 1 of your free questions/)).toBeNull();
    expect(screen.queryByText(/free questions left/)).toBeNull();
  });

  it("names where the answer ran", () => {
    renderPractice({ where: "ON THIS MAC" });
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    act(() => void vi.advanceTimersByTime(PRACTICE_TIMING.answeredAt));
    expect(screen.getByText("ON THIS MAC")).toBeVisible();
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
