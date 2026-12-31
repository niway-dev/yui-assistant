import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { AccountTrial } from "@/lib/account";
import { PlanTab } from "../plan-tab";

const trial: AccountTrial = { included: 5, claimIds: ["claim-1", "claim-2"], enforcement: "soft" };

describe("Plan tab (early access)", () => {
  it("shows the account's used free sessions and no price, picker, switch or cancel", () => {
    const { container } = render(<PlanTab trial={trial} />);

    expect(screen.getByRole("heading", { name: "Your plan" })).toBeInTheDocument();
    expect(screen.getByText("Free during early access.")).toBeInTheDocument();
    expect(screen.getByText("Free", { selector: ".yd-badge" })).toBeInTheDocument();
    expect(screen.getByText("2 of 5 free sessions used on this account.")).toBeInTheDocument();
    expect(
      screen.getByText(/first 3 sessions on each Mac are counted on that Mac only/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/A session counts when Yui gives you its first answer/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Yui is free during early access, with Local models or your own AI keys/),
    ).toBeInTheDocument();
    expect(screen.getByText(/nothing is charged until then/)).toBeInTheDocument();

    expect(screen.queryByRole("button")).toBeNull();
    expect(container).not.toHaveTextContent(/\$\d/);
    expect(container).not.toHaveTextContent(/trial|switch|cancel|pick a plan|choose/i);
  });

  it("shows no count and does not break when the server sends no trial field", () => {
    const { container } = render(<PlanTab />);

    expect(screen.getByRole("heading", { name: "Your plan" })).toBeInTheDocument();
    expect(container).not.toHaveTextContent(/free sessions used/i);
    expect(container).not.toHaveTextContent(/of 5 free sessions/i);
    expect(container).not.toHaveTextContent(/NaN|undefined/);
    expect(screen.getByText("Models and keys")).toBeInTheDocument();
  });

  it("keeps what runs where and the models and keys card", () => {
    render(<PlanTab trial={trial} />);

    expect(screen.getByText("WHAT RUNS WHERE")).toBeInTheDocument();
    expect(
      screen.getAllByText("Your Mac or your keys", { selector: ".yd-run-value" }).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText("Yui Cloud")).toBeNull();
    expect(screen.getByText("Models and keys")).toBeInTheDocument();
  });
});
