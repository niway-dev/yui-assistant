import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  allowedChoices,
  answeringTreeFor,
  DEFAULT_LLM_MODEL_ID,
  ENTITLEMENT_UNRESTRICTED,
  type AnswerPreferences,
} from "@shared/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { TierCards } from "./tier-cards";

const PREFERENCES: AnswerPreferences = {
  version: 1,
  tier: "LOCAL",
  vendor: "LLAMA_CPP",
  modelId: DEFAULT_LLM_MODEL_ID,
  localModelId: DEFAULT_LLM_MODEL_ID,
};

function draw(onChange = vi.fn()) {
  renderWithProviders(
    <TierCards
      tree={answeringTreeFor(PREFERENCES)}
      value="LOCAL"
      onChange={onChange}
      statusLine={(tier) => `status ${tier.id}`}
      variant="settings"
    />,
  );
  return onChange;
}

describe("TierCards", () => {
  beforeEach(() => {
    installFakeApi();
  });

  it("draws CLOUD, LOCAL, BYOK in that order; CLOUD disabled with 'Coming soon' and its message; LOCAL and BYOK enabled", () => {
    draw();
    const group = screen.getByRole("radiogroup", { name: "Where answers run" });
    expect(group).toBeInTheDocument();
    const radios = screen.getAllByRole("radio");
    expect(radios.map((radio) => radio.getAttribute("data-testid"))).toEqual([
      "tier-cloud",
      "tier-local",
      "tier-byok",
    ]);
    expect(radios[0]).toBeDisabled();
    expect(radios[0]).toHaveAttribute("data-status", "coming-soon");
    expect(radios[0]).toHaveTextContent("Coming soon");
    expect(radios[1]).toBeEnabled();
    expect(radios[1]).toBeChecked();
    expect(radios[1]).toHaveTextContent("status LOCAL");
    expect(radios[2]).toBeEnabled();
    expect(radios[2]).not.toBeChecked();
    expect(
      screen.getByText(
        "Yui Cloud is coming soon. Until then, answers run on this Mac or with your own key.",
      ),
    ).toBeInTheDocument();
  });

  it("a disabled tier is not drawn, while a coming-soon one is drawn disabled", () => {
    const tree = allowedChoices(PREFERENCES, ENTITLEMENT_UNRESTRICTED, { BYOK: "disabled" });
    renderWithProviders(
      <TierCards
        tree={tree}
        value="LOCAL"
        onChange={vi.fn()}
        statusLine={(tier) => `status ${tier.id}`}
        variant="settings"
      />,
    );
    expect(screen.getAllByRole("radio").map((radio) => radio.getAttribute("data-testid"))).toEqual([
      "tier-cloud",
      "tier-local",
    ]);
    expect(screen.queryByTestId("tier-byok")).toBeNull();
  });

  it("clicking BYOK calls onChange('BYOK'); clicking CLOUD calls nothing", async () => {
    const user = userEvent.setup();
    const onChange = draw();
    await user.click(screen.getByTestId("tier-cloud"));
    expect(onChange).not.toHaveBeenCalled();
    await user.click(screen.getByTestId("tier-byok"));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("BYOK");
  });
});
