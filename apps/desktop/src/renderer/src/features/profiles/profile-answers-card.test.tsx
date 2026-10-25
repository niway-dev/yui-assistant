import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_LLM_MODEL_ID } from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { ProfileAnswersCard, type ProfileAnswersCardProps } from "./profile-answers-card";

function renderCard(overrides: Partial<ProfileAnswersCardProps> = {}) {
  installFakeApi({});
  const props: ProfileAnswersCardProps = {
    model: undefined,
    confidential: false,
    onModelChange: vi.fn(),
    onConfidentialChange: vi.fn(),
    onFlush: vi.fn(),
    ...overrides,
  };
  renderWithProviders(<ProfileAnswersCard {...props} />);
  return props;
}

const same = () => screen.getByRole("radio", { name: "Same as Settings" });
const local = () => screen.getByRole("radio", { name: "This Mac" });

describe("ProfileAnswersCard", () => {
  it("presses 'Same as Settings' when there is no override", () => {
    renderCard();
    expect(same()).toBeChecked();
    expect(local()).not.toBeChecked();
    expect(screen.getByText("Follows Settings → Answers.")).toBeInTheDocument();
  });

  it("presses 'This Mac' for a local catalog id", () => {
    renderCard({ model: DEFAULT_LLM_MODEL_ID });
    expect(local()).toBeChecked();
    expect(same()).not.toBeChecked();
  });

  it("presses nothing for a cloud id and names it", () => {
    renderCard({ model: "gemini-3.8-flash" });
    expect(same()).not.toBeChecked();
    expect(local()).not.toBeChecked();
    expect(screen.getByText(/Pinned to gemini-3\.8-flash/)).toBeInTheDocument();
  });

  it("choosing 'This Mac' writes the settings' local model id", async () => {
    const props = renderCard();
    await userEvent.click(local());
    expect(props.onModelChange).toHaveBeenCalledWith(DEFAULT_LLM_MODEL_ID);
  });

  it("choosing 'Same as Settings' clears the override", async () => {
    const props = renderCard({ model: DEFAULT_LLM_MODEL_ID });
    await userEvent.click(same());
    expect(props.onModelChange).toHaveBeenCalledWith(undefined);
  });

  it("typing in the override reports the text", async () => {
    const props = renderCard();
    await userEvent.type(screen.getByRole("textbox"), "x");
    expect(props.onModelChange).toHaveBeenCalledWith("x");
  });

  it("shows the typo note for an unknown non-cloud id, not for claude-*", () => {
    renderCard({ model: "qwen-typo" });
    expect(screen.getByText(/doesn't match a local reasoning model id/)).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveAccessibleDescription(
      /doesn't match a local reasoning model id/,
    );
  });

  it("does not show the typo note for a claude id", () => {
    renderCard({ model: "claude-sonnet-5-5" });
    expect(screen.queryByText(/doesn't match a local reasoning model id/)).toBeNull();
  });

  it("the switch reports confidential and flushes", async () => {
    const props = renderCard();
    await userEvent.click(screen.getByRole("switch", { name: "Keep on this Mac" }));
    expect(props.onConfidentialChange).toHaveBeenCalledWith(true);
    expect(props.onFlush).toHaveBeenCalled();
  });

  it("when confidential, shows the Restricted pill, locks the segmented control and says why", () => {
    renderCard({ confidential: true });
    expect(screen.getByText("Restricted")).toBeInTheDocument();
    expect(same()).toBeDisabled();
    expect(local()).toBeDisabled();
    expect(screen.getByText("Locked to This Mac by the restriction below.")).toBeInTheDocument();
  });

  it("disables every control when disabled", () => {
    renderCard({ disabled: true });
    expect(same()).toBeDisabled();
    expect(local()).toBeDisabled();
    expect(screen.getByRole("textbox")).toBeDisabled();
    expect(screen.getByRole("switch")).toBeDisabled();
  });
});
