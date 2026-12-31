import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ScriptDto } from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { ScriptDialog } from "./script-dialog";
import { formatScriptStamp } from "./script-stamp";

const NOW = new Date(2026, 9, 29, 9, 5);

function renderDialog(script: ScriptDto | null = null) {
  const onSaved = vi.fn();
  const onCancel = vi.fn();
  renderWithProviders(
    <ScriptDialog script={script} onSaved={onSaved} onCancel={onCancel} now={() => NOW} />,
  );
  return { onSaved, onCancel };
}

describe("formatScriptStamp", () => {
  it("is local YYYY-MM-DD HH.MM, with a dot a filename can hold", () => {
    expect(formatScriptStamp(NOW)).toBe("2026-10-29 09.05");
  });
});

describe("ScriptDialog", () => {
  it("prefills the title with the stamp and starts in the text", () => {
    installFakeApi();
    renderDialog();

    expect(screen.getByTestId("script-dialog-title")).toHaveValue("Script 2026-10-29 09.05");
    expect(screen.getByTestId("script-dialog-text")).toHaveFocus();
    expect(screen.getByRole("dialog")).toHaveAccessibleName("New script");
  });

  it("keeps Save disabled while the text is empty or blank", async () => {
    installFakeApi();
    const user = userEvent.setup();
    renderDialog();
    const save = screen.getByTestId("script-dialog-save");

    expect(save).toBeDisabled();
    await user.type(screen.getByTestId("script-dialog-text"), "   ");
    expect(save).toBeDisabled();
    await user.type(screen.getByTestId("script-dialog-text"), "x");
    expect(save).toBeEnabled();
  });

  it("saves with the prefilled title, and a taken one is suffixed by the store", async () => {
    const state = installFakeApi({
      scripts: [
        {
          filename: "Script 2026-10-29 09.05.md",
          title: "Script 2026-10-29 09.05",
          content: "first",
          revision: "r1",
          lastUsedAt: 1,
        },
      ],
    });
    const user = userEvent.setup();
    const { onSaved } = renderDialog();

    await user.type(screen.getByTestId("script-dialog-text"), "second");
    await user.click(screen.getByTestId("script-dialog-save"));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(onSaved.mock.calls[0]?.[0]).toMatchObject({
      filename: "Script 2026-10-29 09.05 (2).md",
      content: "second",
    });
    expect(state.saveScriptCalls).toEqual([
      {
        filename: null,
        title: "Script 2026-10-29 09.05",
        content: "second",
        expectedRevision: null,
      },
    ]);
  });

  it("falls back to the stamp when the title is cleared", async () => {
    const state = installFakeApi();
    const user = userEvent.setup();
    renderDialog();

    await user.clear(screen.getByTestId("script-dialog-title"));
    await user.type(screen.getByTestId("script-dialog-text"), "x");
    await user.click(screen.getByTestId("script-dialog-save"));

    await waitFor(() => expect(state.saveScriptCalls).toHaveLength(1));
    expect(state.saveScriptCalls[0]?.title).toBe("Script 2026-10-29 09.05");
  });

  it("closes on Escape and on Cancel without saving", async () => {
    const state = installFakeApi();
    const user = userEvent.setup();
    const { onCancel } = renderDialog();

    await user.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(state.saveScriptCalls).toEqual([]);
  });

  it("keeps the draft on a revision conflict, and a second Save replaces the disk version", async () => {
    const state = installFakeApi({
      scripts: [
        { filename: "Intro.md", title: "Intro", content: "on disk", revision: "r2", lastUsedAt: 1 },
      ],
    });
    const user = userEvent.setup();
    const { onSaved } = renderDialog({
      filename: "Intro.md",
      title: "Intro",
      content: "old",
      revision: "r1",
      lastUsedAt: 1,
    });

    await user.type(screen.getByTestId("script-dialog-text"), " mine");
    await user.click(screen.getByTestId("script-dialog-save"));

    expect(await screen.findByRole("alert")).toHaveTextContent("changed outside the app");
    expect(screen.getByTestId("script-dialog-text")).toHaveValue("old mine");
    expect(onSaved).not.toHaveBeenCalled();

    await user.click(screen.getByTestId("script-dialog-save"));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(state.saveScriptCalls[1]?.expectedRevision).toBe("r2");
  });
});
