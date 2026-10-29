import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import type { ProfileNoteDto } from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { ScriptTab } from "./script-tab";

const t = messages.en.script;

const notes: ProfileNoteDto[] = [
  { filename: "intro.md", content: "# Intro\n\nHello **world**", revision: "r1" },
  { filename: "demo.md", content: "Second note", revision: "r2" },
];

beforeEach(() => {
  installFakeApi();
});

describe("ScriptTab", () => {
  it("lists the notes by filename and shows the first one rendered as markdown", () => {
    renderWithProviders(<ScriptTab notes={notes} profileName="Acme" />);

    expect(within(screen.getByTestId("script-picker")).getByRole("combobox")).toHaveTextContent(
      "intro.md",
    );
    expect(screen.getByTestId("script-position")).toHaveTextContent("1 of 2");
    const pane = screen.getByTestId("script-pane");
    expect(pane).toHaveAttribute("data-filename", "intro.md");
    expect(within(pane).getByRole("heading", { name: "Intro" })).toBeInTheDocument();
    expect(within(pane).getByText("world").tagName).toBe("STRONG");
  });

  it("switches the pane when another note is picked", async () => {
    const user = userEvent.setup();
    renderWithProviders(<ScriptTab notes={notes} profileName="Acme" />);

    await user.click(screen.getByRole("combobox"));
    await user.click(screen.getByText("demo.md"));

    const pane = screen.getByTestId("script-pane");
    expect(pane).toHaveAttribute("data-filename", "demo.md");
    expect(within(pane).getByText("Second note")).toBeInTheDocument();
    expect(screen.getByTestId("script-position")).toHaveTextContent("2 of 2");
  });

  it("cycles the text size s -> m -> l -> s from the size button, starting at m", async () => {
    const user = userEvent.setup();
    renderWithProviders(<ScriptTab notes={notes} profileName="Acme" />);
    const pane = screen.getByTestId("script-pane");
    const button = screen.getByTestId("script-size");

    expect(pane).toHaveAttribute("data-size", "m");
    expect(button).toHaveAccessibleName(t.sizeLabel.replace("{size}", t.sizeMedium));
    await user.click(button);
    expect(pane).toHaveAttribute("data-size", "l");
    expect(button).toHaveAccessibleName(t.sizeLabel.replace("{size}", t.sizeLarge));
    await user.click(button);
    expect(pane).toHaveAttribute("data-size", "s");
    expect(button).toHaveAccessibleName(t.sizeLabel.replace("{size}", t.sizeSmall));
    await user.click(button);
    expect(pane).toHaveAttribute("data-size", "m");
  });

  it("shows the loading state while notes are undefined and never the empty state", () => {
    renderWithProviders(<ScriptTab notes={undefined} profileName="Acme" />);

    expect(screen.getByTestId("script-loading")).toHaveTextContent(t.loading);
    expect(screen.queryByTestId("script-empty")).not.toBeInTheDocument();
    expect(screen.queryByTestId("script-pane")).not.toBeInTheDocument();
  });

  it("shows the empty state for a profile with no notes", () => {
    renderWithProviders(<ScriptTab notes={[]} profileName="Acme" />);

    const empty = screen.getByTestId("script-empty");
    expect(empty).toHaveTextContent(t.emptyTitle);
    expect(empty).toHaveTextContent(t.emptyBody);
    expect(screen.queryByTestId("script-picker")).not.toBeInTheDocument();
    expect(screen.queryByTestId("script-pane")).not.toBeInTheDocument();
  });

  it("shows the profile-missing state for null", () => {
    renderWithProviders(<ScriptTab notes={null} profileName={null} />);

    expect(screen.getByTestId("script-profile-missing")).toHaveTextContent(t.profileMissing);
    expect(screen.queryByTestId("script-pane")).not.toBeInTheDocument();
  });

  it("opens a new session's notes on the first note, not the one picked last session", async () => {
    const user = userEvent.setup();
    function Harness() {
      const [current, setCurrent] = useState<typeof notes | null>(notes);
      return (
        <>
          <button type="button" onClick={() => setCurrent(null)}>
            end
          </button>
          <button type="button" onClick={() => setCurrent([...notes])}>
            start
          </button>
          <ScriptTab notes={current} profileName="Acme" />
        </>
      );
    }
    renderWithProviders(<Harness />);
    await user.click(screen.getByRole("combobox"));
    await user.click(screen.getByText("demo.md"));

    await user.click(screen.getByRole("button", { name: "end" }));
    await user.click(screen.getByRole("button", { name: "start" }));

    expect(screen.getByTestId("script-pane")).toHaveAttribute("data-filename", "intro.md");
  });

  it("falls back to the first note when the selected filename disappears", async () => {
    const user = userEvent.setup();
    // rerender() would drop the providers, so the notes change from inside.
    function Harness() {
      const [current, setCurrent] = useState(notes);
      return (
        <>
          <button
            type="button"
            onClick={() => setCurrent([{ filename: "other.md", content: "x", revision: "r3" }])}
          >
            replace
          </button>
          <ScriptTab notes={current} profileName="Acme" />
        </>
      );
    }
    renderWithProviders(<Harness />);
    await user.click(screen.getByRole("combobox"));
    await user.click(screen.getByText("demo.md"));
    expect(screen.getByTestId("script-pane")).toHaveAttribute("data-filename", "demo.md");

    await user.click(screen.getByRole("button", { name: "replace" }));

    expect(screen.getByTestId("script-pane")).toHaveAttribute("data-filename", "other.md");
    expect(screen.getByTestId("script-position")).toHaveTextContent("1 of 1");
  });

  it("renders an empty pane, not the empty state, for a note with an empty body", () => {
    renderWithProviders(
      <ScriptTab
        notes={[{ filename: "blank.md", content: "", revision: "r1" }]}
        profileName="Acme"
      />,
    );

    expect(screen.getByTestId("script-pane")).toHaveAttribute("data-filename", "blank.md");
    expect(screen.queryByTestId("script-empty")).not.toBeInTheDocument();
  });
});
