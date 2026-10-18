import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PlanIntent } from "../plan-intent";
import { account, plan } from "./fixtures";

const selectPlan = vi.fn();
let accountData: ReturnType<typeof account> | undefined;

vi.mock("@/lib/account", () => ({
  useAccount: () => ({ data: accountData }),
  useSelectPlan: () => ({ mutate: selectPlan }),
}));

beforeEach(() => {
  selectPlan.mockReset();
  accountData = account(plan());
});

describe("PlanIntent", () => {
  it("applies ?plan= once when the account has no plan, then reports it handled", () => {
    accountData = account(null);
    const handled = vi.fn();
    const { rerender } = render(<PlanIntent intent="license" onHandled={handled} />);
    expect(selectPlan).toHaveBeenCalledTimes(1);
    expect(selectPlan.mock.calls[0][0]).toEqual({ kind: "license" });
    selectPlan.mock.calls[0][1].onSettled();
    expect(handled).toHaveBeenCalledTimes(1);

    rerender(<PlanIntent intent="license" onHandled={handled} />);
    expect(selectPlan).toHaveBeenCalledTimes(1);
  });

  it("ignores ?plan= when the account already has a plan", () => {
    const handled = vi.fn();
    render(<PlanIntent intent="license" onHandled={handled} />);
    expect(selectPlan).not.toHaveBeenCalled();
    expect(handled).toHaveBeenCalledTimes(1);
  });

  it("does nothing without an intent", () => {
    const handled = vi.fn();
    render(<PlanIntent onHandled={handled} />);
    expect(selectPlan).not.toHaveBeenCalled();
    expect(handled).not.toHaveBeenCalled();
  });
});
