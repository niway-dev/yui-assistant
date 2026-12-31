import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import type { ScriptDto } from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { ScriptsPage } from "./scripts-page";

const ts = messages.en.scripts;

const script = (title: string, content: string, lastUsedAt: number): ScriptDto => ({
  filename: `${title}.md`,
  title,
  content,
  revision: `r-${title}`,
  lastUsedAt,
});

const rowTitles = (): string[] =>
  screen.getAllByTestId("scripts-row").map((row) => row.querySelector("span")?.textContent ?? "");

describe("ScriptsPage", () => {
  it("explains that scripts never reach the AI", async () => {
    installFakeApi();
    renderWithProviders(<ScriptsPage />);

    expect(screen.getByTestId("scripts-page")).toHaveTextContent(
      "Only for you to read during a session. Never sent to the AI.",
    );
    expect(await screen.findByTestId("scripts-empty")).toHaveTextContent(ts.emptyTitle);
  });

  it("lists every script, most recently used first, with its size", async () => {
    installFakeApi({ scripts: [script("Old", "x".repeat(812), 1), script("New", "y", 2)] });
    renderWithProviders(<ScriptsPage />);

    await screen.findByTestId("scripts-list");
    expect(rowTitles()).toEqual(["New", "Old"]);
    expect(screen.getAllByTestId("scripts-row")[1]).toHaveTextContent("812 B");
  });

  it("creates a script through the shared dialog and lists it at once", async () => {
    const user = userEvent.setup();
    installFakeApi({ scripts: [script("Old", "x", 1)] });
    renderWithProviders(<ScriptsPage />);
    await screen.findByTestId("scripts-list");

    await user.click(screen.getByTestId("scripts-new"));
    const title = screen.getByTestId("script-dialog-title");
    await user.clear(title);
    await user.type(title, "Pitch");
    await user.type(screen.getByTestId("script-dialog-text"), "Hello");
    await user.click(screen.getByTestId("script-dialog-save"));

    await waitFor(() => expect(rowTitles()).toEqual(["Pitch", "Old"]));
  });

  it("edits and deletes from a row, deleting only after confirmation", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ scripts: [script("Intro", "a", 1)] });
    renderWithProviders(<ScriptsPage />);
    await screen.findByTestId("scripts-list");

    await user.click(screen.getByRole("button", { name: "Edit Intro" }));
    expect(screen.getByTestId("script-dialog-text")).toHaveValue("a");
    await user.click(screen.getByRole("button", { name: ts.cancel }));

    await user.click(screen.getByRole("button", { name: "Delete Intro" }));
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: ts.delete }),
    );
    await waitFor(() => expect(screen.getByTestId("scripts-empty")).toBeInTheDocument());
    expect(state.deleteScriptCalls).toEqual(["Intro.md"]);
  });

  it("follows changes made in another window", async () => {
    const state = installFakeApi({ scripts: [script("A", "a", 1)] });
    renderWithProviders(<ScriptsPage />);
    await screen.findByTestId("scripts-list");

    // The panel saves a script mid-session; main broadcasts scripts:changed.
    await act(async () => {
      state.scripts = [...state.scripts, script("From panel", "b", 5)];
      state.emitScriptsChanged();
    });

    await waitFor(() => expect(rowTitles()).toEqual(["From panel", "A"]));
  });
});
