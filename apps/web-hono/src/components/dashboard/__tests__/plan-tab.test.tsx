import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PlanTab } from "../plan-tab";
import { NOW, account, plan } from "./fixtures";

const selectPlan = vi.fn();
const cancelPlan = vi.fn();

vi.mock("@/lib/account", () => ({
  useSelectPlan: () => ({ mutate: selectPlan, isPending: false, isError: false }),
  useCancelPlan: () => ({ mutate: cancelPlan, isPending: false, isError: false }),
}));

beforeEach(() => {
  selectPlan.mockClear();
  cancelPlan.mockClear();
});

const renderTab = (p: ReturnType<typeof plan> | null) =>
  render(<PlanTab account={account(p)} now={NOW} />);

describe("Plan tab", () => {
  it("shows days left, price and the computed first charge for a Cloud trial", () => {
    renderTab(plan());

    expect(screen.getByRole("heading", { name: "Yui Cloud" })).toBeInTheDocument();
    expect(screen.getByText("Trial · 9 days left")).toBeInTheDocument();
    expect(screen.getByText("$24")).toBeInTheDocument();
    expect(screen.getByText("/ month, billed yearly")).toBeInTheDocument();
    expect(
      screen.getByText(
        "First charge Oct 29 · $288.00 yearly. Cancel before and you won’t be charged.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Yui Cloud", { selector: ".yd-run-value" })).toBeInTheDocument();
  });

  it("says the trial starts on first activation when there is no end date", () => {
    renderTab(plan({ kind: "license", priceMonthlyUsd: 8, trialEndsAt: null }));

    expect(screen.getByText("Trial starts when you activate a Mac")).toBeInTheDocument();
    expect(screen.getByText(/\$96\.00 yearly/)).toBeInTheDocument();
    expect(screen.getByText("Models and keys")).toBeInTheDocument();
  });

  it("shows a canceled plan without a cancel button", () => {
    renderTab(plan({ status: "canceled" }));

    expect(screen.getByText("Canceled")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel plan" })).toBeNull();
    expect(screen.getByText("Canceled. You won’t be charged again.")).toBeInTheDocument();
  });

  it("does not invent Cloud usage numbers", () => {
    renderTab(plan());

    expect(screen.getByText("Usage tracking starts with Yui Cloud.")).toBeInTheDocument();
    expect(screen.queryByText(/12\.4/)).toBeNull();
  });

  it("offers both plans when the account has none", () => {
    renderTab(null);

    fireEvent.click(screen.getByRole("button", { name: "Choose License" }));
    expect(selectPlan).toHaveBeenCalledWith({ kind: "license" });
    expect(screen.getByText("$8")).toBeInTheDocument();
    expect(screen.getByText("$24")).toBeInTheDocument();
  });

  it("switches to the other plan", () => {
    renderTab(plan());

    fireEvent.click(screen.getByRole("button", { name: /Switch to License/ }));
    expect(selectPlan).toHaveBeenCalledWith({ kind: "license" });
  });

  it("asks for confirmation before canceling", () => {
    renderTab(plan());

    fireEvent.click(screen.getByRole("button", { name: "Cancel plan" }));
    expect(cancelPlan).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Yes, cancel plan" }));
    expect(cancelPlan).toHaveBeenCalledTimes(1);
  });
});
