import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BillingTab } from "../billing-tab";
import { FAQ } from "../copy";
import { HowTab } from "../how-tab";
import { plan } from "./fixtures";

describe("Billing tab", () => {
  it("never shows a card number, expiry or invoice rows", () => {
    const { container } = render(<BillingTab plan={plan()} />);

    expect(container).not.toHaveTextContent(/4242/);
    expect(container).not.toHaveTextContent(/visa/i);
    expect(container).not.toHaveTextContent(/expires/i);
    expect(container.querySelectorAll("table, [role='row']")).toHaveLength(0);
    expect(
      screen.getByText("No payment method on file. You’ll add one before your trial ends."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Billing starts when your trial ends. Invoices will appear here."),
    ).toBeInTheDocument();
  });

  it("computes the next charge from the plan", () => {
    render(<BillingTab plan={plan()} />);

    expect(screen.getByText("$288.00")).toBeInTheDocument();
    expect(screen.getByText("Yui Cloud yearly · Oct 29, 2026")).toBeInTheDocument();
  });

  it("has no next charge without a plan or after cancellation", () => {
    const { rerender } = render(<BillingTab plan={null} />);
    expect(screen.getByText("Pick a plan to see your next charge.")).toBeInTheDocument();

    rerender(<BillingTab plan={plan({ status: "canceled" })} />);
    expect(screen.getByText("No upcoming charge.")).toBeInTheDocument();
  });
});

describe("How it works tab", () => {
  it("renders every FAQ entry", () => {
    render(<HowTab />);

    expect(FAQ).toHaveLength(5);
    for (const item of FAQ) {
      expect(screen.getByRole("heading", { name: item.q })).toBeInTheDocument();
      expect(screen.getByText(item.a)).toBeInTheDocument();
    }
  });
});
