import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PlanTab } from "../plan-tab";

describe("Plan tab (early access)", () => {
  it("shows the early-access card with no price, picker, switch, cancel or trial", () => {
    const { container } = render(<PlanTab />);

    expect(screen.getByRole("heading", { name: "Your plan" })).toBeInTheDocument();
    expect(screen.getByText("Free during early access.")).toBeInTheDocument();
    expect(screen.getByText("Early access", { selector: ".yd-badge" })).toBeInTheDocument();
    expect(
      screen.getByText(/Yui is free during early access, with Local models or your own AI keys/),
    ).toBeInTheDocument();
    expect(screen.getByText(/nothing is charged until then/)).toBeInTheDocument();

    expect(screen.queryByRole("button")).toBeNull();
    expect(container).not.toHaveTextContent(/\$\d/);
    expect(container).not.toHaveTextContent(/trial|switch|cancel|pick a plan|choose/i);
  });

  it("keeps what runs where and the models and keys card", () => {
    render(<PlanTab />);

    expect(screen.getByText("WHAT RUNS WHERE")).toBeInTheDocument();
    expect(
      screen.getAllByText("Your Mac or your keys", { selector: ".yd-run-value" }).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText("Yui Cloud")).toBeNull();
    expect(screen.getByText("Models and keys")).toBeInTheDocument();
  });
});
