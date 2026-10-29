import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import type { ScriptDto } from "@shared/types";
import { useScripts } from "@renderer/features/scripts/use-scripts";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { ScriptTab } from "./script-tab";

const t = messages.en.script;
const ts = messages.en.scripts;

const script = (title: string, content: string, lastUsedAt: number): ScriptDto => ({
  filename: `${title}.md`,
  title,
  content,
  revision: `r-${title}`,
  lastUsedAt,
});

const INTRO = script("Intro", "# Intro\n\nHello **world**", 20);
const DEMO = script("Demo", "Second script", 10);

/** The tab as the panel mounts it: the list from `useScripts`, kept live by `scripts:changed`. */
function Connected({ sessionId = "s1" }: { sessionId?: string | null }) {
  const { scripts } = useScripts();
  return <ScriptTab scripts={scripts} sessionId={sessionId} />;
}

async function renderConnected(scripts: ScriptDto[] = [INTRO, DEMO]) {
  const state = installFakeApi({ scripts });
  renderWithProviders(<Connected />);
  if (scripts.length > 0) await screen.findByTestId("script-pane");
  else await screen.findByTestId("script-empty");
  return state;
}

describe("ScriptTab — reading", () => {
  it("lists scripts by title, most recently used first, and opens on the last used", async () => {
    await renderConnected([DEMO, INTRO]);

    expect(within(screen.getByTestId("script-picker")).getByRole("combobox")).toHaveTextContent(
      "Intro",
    );
    const pane = screen.getByTestId("script-pane");
    expect(pane).toHaveAttribute("data-filename", "Intro.md");
    expect(within(pane).getByRole("heading", { name: "Intro" })).toBeInTheDocument();
    expect(within(pane).getByText("world").tagName).toBe("STRONG");

    await userEvent.setup().click(screen.getByRole("combobox"));
    const options = screen.getAllByRole("option").map((option) => option.textContent);
    expect(options).toEqual(["Intro", "Demo"]);
  });

  it("shows scripts only — never the profile's reference notes", async () => {
    installFakeApi({
      profiles: [{ name: "Acme", notes: [{ filename: "cv.md", content: "My CV" }] }],
      scripts: [DEMO],
    });
    renderWithProviders(<Connected />);
    await screen.findByTestId("script-pane");

    expect(screen.queryByText("cv.md")).not.toBeInTheDocument();
    expect(screen.queryByText("My CV")).not.toBeInTheDocument();
    expect(screen.getByTestId("script-pane")).toHaveAttribute("data-filename", "Demo.md");
  });

  it("switches the pane when another script is picked, and marks it used", async () => {
    const user = userEvent.setup();
    const state = await renderConnected();

    await user.click(screen.getByRole("combobox"));
    await user.click(screen.getByRole("option", { name: "Demo" }));

    const pane = screen.getByTestId("script-pane");
    expect(pane).toHaveAttribute("data-filename", "Demo.md");
    expect(within(pane).getByText("Second script")).toBeInTheDocument();
    expect(state.markScriptUsedCalls).toEqual(["Demo.md"]);
  });

  it("keeps the script on screen when another window reorders the list", async () => {
    const state = await renderConnected();

    // The main window edits Demo: it moves to the top of every list.
    await act(async () => {
      await window.api.scripts.markUsed("Demo.md");
    });
    expect(state.scripts.find((s) => s.filename === "Demo.md")?.lastUsedAt).toBeGreaterThan(20);

    expect(screen.getByTestId("script-pane")).toHaveAttribute("data-filename", "Intro.md");
  });

  it("cycles the text size m -> l -> s -> m from the size button", async () => {
    const user = userEvent.setup();
    await renderConnected();
    const pane = screen.getByTestId("script-pane");
    const button = screen.getByTestId("script-size");

    expect(pane).toHaveAttribute("data-size", "m");
    expect(button).toHaveAccessibleName(t.sizeLabel.replace("{size}", t.sizeMedium));
    await user.click(button);
    expect(pane).toHaveAttribute("data-size", "l");
    await user.click(button);
    expect(pane).toHaveAttribute("data-size", "s");
    await user.click(button);
    expect(pane).toHaveAttribute("data-size", "m");
  });

  it("shows the loading state while the list is undefined", () => {
    installFakeApi();
    renderWithProviders(<ScriptTab scripts={undefined} sessionId="s1" />);

    expect(screen.getByTestId("script-loading")).toHaveTextContent(t.loading);
    expect(screen.queryByTestId("script-empty")).not.toBeInTheDocument();
  });

  it("renders an empty pane, not the empty state, for a script with an empty body", async () => {
    await renderConnected([script("Blank", "", 1)]);

    expect(screen.getByTestId("script-pane")).toHaveAttribute("data-filename", "Blank.md");
    expect(screen.queryByTestId("script-empty")).not.toBeInTheDocument();
  });

  it("opens a new session on the most recently used script", async () => {
    const user = userEvent.setup();
    installFakeApi({ scripts: [INTRO, DEMO] });
    function Harness() {
      const [sessionId, setSessionId] = useState("s1");
      const { scripts } = useScripts();
      return (
        <>
          <button type="button" onClick={() => setSessionId("s2")}>
            next session
          </button>
          <ScriptTab scripts={scripts} sessionId={sessionId} />
        </>
      );
    }
    renderWithProviders(<Harness />);
    await screen.findByTestId("script-pane");
    // Edited in the main window between sessions: now the most recent.
    await act(async () => {
      await window.api.scripts.markUsed("Demo.md");
    });
    expect(screen.getByTestId("script-pane")).toHaveAttribute("data-filename", "Intro.md");

    await user.click(screen.getByRole("button", { name: "next session" }));

    expect(screen.getByTestId("script-pane")).toHaveAttribute("data-filename", "Demo.md");
  });
});

describe("ScriptTab — empty", () => {
  it("says scripts are never sent to the AI and offers New script", async () => {
    await renderConnected([]);

    const empty = screen.getByTestId("script-empty");
    expect(empty).toHaveTextContent(t.emptyTitle);
    expect(empty).toHaveTextContent("Never sent to the AI.");
    expect(within(empty).getByRole("button", { name: ts.new })).toBeInTheDocument();
    expect(screen.queryByTestId("script-picker")).not.toBeInTheDocument();
  });

  it("shows a script pasted from the empty state at once", async () => {
    const user = userEvent.setup();
    await renderConnected([]);

    await user.click(screen.getByRole("button", { name: ts.new }));
    await user.type(screen.getByTestId("script-dialog-text"), "Line one");
    await user.click(screen.getByTestId("script-dialog-save"));

    const pane = await screen.findByTestId("script-pane");
    expect(within(pane).getByText("Line one")).toBeInTheDocument();
    expect(screen.queryByTestId("script-dialog")).not.toBeInTheDocument();
  });
});

describe("ScriptTab — New, Edit, Delete", () => {
  it("selects a new script as soon as it is saved", async () => {
    const user = userEvent.setup();
    const state = await renderConnected();

    await user.click(screen.getByTestId("script-new"));
    const title = screen.getByTestId("script-dialog-title");
    await user.clear(title);
    await user.type(title, "Outro");
    await user.type(screen.getByTestId("script-dialog-text"), "Bye");
    await user.click(screen.getByTestId("script-dialog-save"));

    await waitFor(() =>
      expect(screen.getByTestId("script-pane")).toHaveAttribute("data-filename", "Outro.md"),
    );
    expect(state.saveScriptCalls).toEqual([
      { filename: null, title: "Outro", content: "Bye", expectedRevision: null },
    ]);
    expect(screen.getByRole("combobox")).toHaveTextContent("Outro");
  });

  it("edits the script on screen, renaming it through the title", async () => {
    const user = userEvent.setup();
    const state = await renderConnected();

    await user.click(screen.getByTestId("script-edit"));
    const title = screen.getByTestId("script-dialog-title");
    expect(title).toHaveValue("Intro");
    expect(screen.getByTestId("script-dialog-text")).toHaveValue(INTRO.content);
    await user.clear(title);
    await user.type(title, "Opening");
    await user.click(screen.getByTestId("script-dialog-save"));

    await waitFor(() =>
      expect(screen.getByTestId("script-pane")).toHaveAttribute("data-filename", "Opening.md"),
    );
    expect(state.saveScriptCalls[0]).toMatchObject({
      filename: "Intro.md",
      expectedRevision: INTRO.revision,
    });
  });

  it("deletes only after the in-app confirmation, then shows the next script", async () => {
    const user = userEvent.setup();
    const state = await renderConnected();

    await user.click(screen.getByTestId("script-delete"));
    const confirm = screen.getByRole("alertdialog");
    expect(confirm).toHaveTextContent("Intro");
    expect(state.deleteScriptCalls).toEqual([]);
    await user.click(within(confirm).getByRole("button", { name: ts.delete }));

    await waitFor(() =>
      expect(screen.getByTestId("script-pane")).toHaveAttribute("data-filename", "Demo.md"),
    );
    expect(state.deleteScriptCalls).toEqual(["Intro.md"]);
  });
});
