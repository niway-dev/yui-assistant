import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardPage } from "../dashboard-page";
import { DEVICES, account, plan } from "./fixtures";

const selectPlan = vi.fn();
let accountState: {
  isPending: boolean;
  isError: boolean;
  data: ReturnType<typeof account> | undefined;
};

vi.mock("@/lib/account", () => ({
  useAccount: () => ({ ...accountState, refetch: vi.fn() }),
  useSelectPlan: () => ({ mutate: selectPlan, isPending: false, isError: false }),
  useCancelPlan: () => ({ mutate: vi.fn(), isPending: false, isError: false }),
  useDevices: () => ({ isPending: false, isError: false, data: DEVICES, refetch: vi.fn() }),
  useRevokeDevice: () => ({ mutate: vi.fn(), isError: false }),
}));

beforeEach(() => {
  selectPlan.mockReset();
  accountState = { isPending: false, isError: false, data: account(plan()) };
});

describe("DashboardPage", () => {
  it("shows the signed-in email and initials in the header", () => {
    render(<DashboardPage onSignOut={vi.fn()} />);

    expect(screen.getByText("diego@niway.pe")).toBeInTheDocument();
    expect(screen.getByText("DP")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Your plan" })).toBeInTheDocument();
  });

  it("switches tabs from the nav", () => {
    render(<DashboardPage onSignOut={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Macs" }));
    expect(screen.getByRole("heading", { level: 1, name: "Your Macs" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Macs" })).toHaveAttribute("aria-current", "page");

    fireEvent.click(screen.getByRole("button", { name: "Billing" }));
    expect(screen.getByRole("heading", { level: 1, name: "Billing" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "How it works" }));
    expect(
      screen.getByRole("heading", { level: 1, name: "How the plans work" }),
    ).toBeInTheDocument();
  });

  it("calls onSignOut from the nav", () => {
    const onSignOut = vi.fn();
    render(<DashboardPage onSignOut={onSignOut} />);

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });

  it("does not render a download link while no verified build exists", () => {
    render(<DashboardPage onSignOut={vi.fn()} />);
    expect(screen.queryByRole("link", { name: /download/i })).toBeNull();
  });

  it("applies ?plan= once when the account has no plan, then reports it handled", () => {
    accountState = { isPending: false, isError: false, data: account(null) };
    const handled = vi.fn();
    const { rerender } = render(
      <DashboardPage planIntent="license" onPlanIntentHandled={handled} onSignOut={vi.fn()} />,
    );
    expect(selectPlan).toHaveBeenCalledTimes(1);
    expect(selectPlan.mock.calls[0][0]).toEqual({ kind: "license" });
    selectPlan.mock.calls[0][1].onSettled();
    expect(handled).toHaveBeenCalledTimes(1);

    rerender(
      <DashboardPage planIntent="license" onPlanIntentHandled={handled} onSignOut={vi.fn()} />,
    );
    expect(selectPlan).toHaveBeenCalledTimes(1);
  });

  it("ignores ?plan= when the account already has a plan", () => {
    const handled = vi.fn();
    render(
      <DashboardPage planIntent="license" onPlanIntentHandled={handled} onSignOut={vi.fn()} />,
    );

    expect(selectPlan).not.toHaveBeenCalled();
    expect(handled).toHaveBeenCalledTimes(1);
  });

  it("shows loading and error states", () => {
    accountState = { isPending: true, isError: false, data: undefined };
    const { rerender } = render(<DashboardPage onSignOut={vi.fn()} />);
    expect(screen.getByText("Loading your account…")).toBeInTheDocument();

    accountState = { isPending: false, isError: true, data: undefined };
    rerender(<DashboardPage onSignOut={vi.fn()} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn’t load your account.");
  });
});
