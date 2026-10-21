import { screen } from "@testing-library/react";
import { answeringTreeFor, type AnswerPreferences, type ModelNode } from "@shared/types";
import { beforeEach, describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { EffortFields } from "./effort-fields";

const PREFERENCES: AnswerPreferences = {
  version: 1,
  tier: "BYOK",
  vendor: "GEMINI",
  modelId: "gemini-3.8-flash",
  localModelId: "local",
};

function byokModel(): ModelNode {
  const tree = answeringTreeFor(PREFERENCES);
  const vendor = tree.tiers.find((tier) => tier.id === "BYOK")!.vendors[0]!;
  return (vendor.models as readonly ModelNode[])[0]!;
}

describe("EffortFields", () => {
  beforeEach(() => {
    installFakeApi();
  });

  it("shows Short answers=low and Explanations=high as the only, disabled choices for gemini-3.8-flash", () => {
    renderWithProviders(<EffortFields model={byokModel()} value={undefined} />);
    expect(screen.getByTestId("effort-fields")).toBeInTheDocument();
    expect(screen.getByText(/Short answers run at low effort/)).toBeInTheDocument();
    const short = screen.getByRole("combobox", { name: "Short answers" });
    const explanations = screen.getByRole("combobox", { name: "Explanations" });
    expect(short).toBeDisabled();
    expect(explanations).toBeDisabled();
    expect(short).toHaveValue("low");
    expect(explanations).toHaveValue("high");
    for (const select of [short, explanations]) {
      const options = Array.from(select.querySelectorAll("option")).map((o) => o.value);
      expect(options).toEqual(byokModel().options[0]!.choices);
    }
    expect(screen.getAllByText("Coming soon").length).toBeGreaterThan(0);
  });

  it("says not adjustable for a model without an effort option", () => {
    renderWithProviders(<EffortFields model={null} value={undefined} />);
    expect(screen.getByText("Not adjustable for this model")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });
});
