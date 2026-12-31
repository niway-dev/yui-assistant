import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { SpeakerLabelPopover } from "./speaker-label-popover";

const t = messages.en.speakers;

function renderPopover(overrides: Partial<Parameters<typeof SpeakerLabelPopover>[0]> = {}) {
  const onRename = vi.fn();
  const onClose = vi.fn();
  renderWithProviders(
    <SpeakerLabelPopover
      voiceId="them:1"
      currentName={null}
      suggestions={[]}
      onRename={onRename}
      onClose={onClose}
      {...overrides}
    />,
  );
  return { onRename, onClose };
}

describe("SpeakerLabelPopover", () => {
  beforeEach(() => {
    installFakeApi();
  });

  it("is an in-DOM dialog named by the rename title, with its input focused", () => {
    renderPopover();
    expect(screen.getByRole("dialog", { name: t.renameTitle })).toBeInTheDocument();
    expect(screen.getByTestId("speaker-label-input")).toHaveFocus();
    expect(screen.getByTestId("speaker-label-input")).toHaveAttribute("maxlength", "60");
  });

  it("saves a trimmed name on Enter and closes", async () => {
    const user = userEvent.setup();
    const { onRename, onClose } = renderPopover();
    await user.type(screen.getByTestId("speaker-label-input"), "  Ana  {Enter}");
    expect(onRename).toHaveBeenCalledWith("Ana");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("saves on the Save button and caps names at 60 characters", async () => {
    const user = userEvent.setup();
    const { onRename, onClose } = renderPopover();
    const input = screen.getByTestId("speaker-label-input");
    await user.type(input, "a".repeat(70));
    expect(input).toHaveValue("a".repeat(60));
    await user.click(screen.getByTestId("speaker-label-save"));
    expect(onRename).toHaveBeenCalledWith("a".repeat(60));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("saves a suggestion pill in one click and closes", async () => {
    const user = userEvent.setup();
    const { onRename, onClose } = renderPopover({ suggestions: ["Ana", "Luis"] });
    await user.click(screen.getByRole("button", { name: "Luis" }));
    expect(onRename).toHaveBeenCalledWith("Luis");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Reset clears the name to null and closes", async () => {
    const user = userEvent.setup();
    const { onRename, onClose } = renderPopover({ currentName: "Ana" });
    expect(screen.getByTestId("speaker-label-input")).toHaveValue("Ana");
    await user.click(screen.getByRole("button", { name: t.renameClear }));
    expect(onRename).toHaveBeenCalledWith(null);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("an empty Save clears the name to null", async () => {
    const user = userEvent.setup();
    const { onRename } = renderPopover({ currentName: "Ana" });
    await user.clear(screen.getByTestId("speaker-label-input"));
    await user.click(screen.getByTestId("speaker-label-save"));
    expect(onRename).toHaveBeenCalledWith(null);
  });

  it("keeps the popover open with an inline error when the rename is rejected", async () => {
    const user = userEvent.setup();
    const onRename = vi.fn().mockRejectedValue(new Error("disk full"));
    const onClose = vi.fn();
    renderWithProviders(
      <SpeakerLabelPopover
        voiceId="them:1"
        currentName={null}
        suggestions={[]}
        onRename={onRename}
        onClose={onClose}
      />,
    );

    await user.type(screen.getByTestId("speaker-label-input"), "Ana{Enter}");

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(onRename).toHaveBeenCalledWith("Ana");
    expect(screen.getByRole("dialog", { name: t.renameTitle })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes on Escape without saving", async () => {
    const user = userEvent.setup();
    const { onRename, onClose } = renderPopover();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onRename).not.toHaveBeenCalled();
  });

  it("closes on an outside click without saving, but not on a click inside", () => {
    const { onRename, onClose } = renderPopover();
    fireEvent.mouseDown(screen.getByTestId("speaker-label-popover"));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onRename).not.toHaveBeenCalled();
  });
});
