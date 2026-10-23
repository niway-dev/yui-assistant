import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BillingTab } from "../billing-tab";
import { FAQ } from "../copy";
import { HowTab } from "../how-tab";

describe("Billing tab (early access)", () => {
  it("shows the early-access state and never a card, price, invoice rows or trial", () => {
    const { container } = render(<BillingTab />);

    expect(screen.getByText("None needed during early access.")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.getByText("Nothing is charged during early access.")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Billing starts later, with notice and an effective date. Invoices will appear here.",
      ),
    ).toBeInTheDocument();
    expect(container).not.toHaveTextContent(/4242|visa|expires|trial|\$\d/i);
    expect(container.querySelectorAll("table, [role='row']")).toHaveLength(0);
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
