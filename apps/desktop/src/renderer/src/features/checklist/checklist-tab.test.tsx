import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { AddReminder, ChecklistTab } from "./checklist-tab";
import type { SessionChecklist } from "./use-session-checklist";

const t = messages.en.checklist;

beforeEach(() => {
  installFakeApi();
});

function list(done: boolean[]): SessionChecklist {
  return {
    items: done.map((isDone, index) => ({
      id: `p-${index}`,
      text: `Item ${index + 1}`,
      done: isDone,
      source: "profile" as const,
    })),
    done: done.filter(Boolean).length,
    total: done.length,
  };
}

describe("ChecklistTab", () => {
  it("shows the count, the profile name and a progress bar", () => {
    renderWithProviders(
      <ChecklistTab checklist={list([true, false, false])} profileName="Acme" onToggle={vi.fn()} />,
    );

    expect(screen.getByTestId("checklist-summary")).toHaveTextContent("1 of 3 done");
    expect(screen.getByText("Acme")).toBeInTheDocument();
    expect(screen.getByTestId("checklist-progress")).toHaveStyle({ width: "33.33333333333333%" });
    expect(screen.queryByTestId("checklist-all-done")).toBeNull();
  });

  it("keeps items in order, ticked or not", () => {
    renderWithProviders(
      <ChecklistTab checklist={list([false, true, false])} profileName={null} onToggle={vi.fn()} />,
    );

    const rows = screen.getAllByTestId("checklist-row");
    expect(rows.map((row) => row.textContent)).toEqual(["Item 1", "Item 2", "Item 3"]);
    expect(rows.map((row) => row.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]);
  });

  it("toggles on a click anywhere on the row", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    renderWithProviders(
      <ChecklistTab checklist={list([false, false])} profileName={null} onToggle={onToggle} />,
    );

    await user.click(screen.getByText("Item 2"));

    expect(onToggle).toHaveBeenCalledWith("p-1");
  });

  it("toggles from the keyboard with Space and Enter", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    renderWithProviders(
      <ChecklistTab checklist={list([false, false])} profileName={null} onToggle={onToggle} />,
    );

    await user.tab();
    expect(screen.getAllByTestId("checklist-row")[0]).toHaveFocus();
    await user.keyboard(" ");
    await user.keyboard("{Enter}");

    expect(onToggle).toHaveBeenCalledTimes(2);
    expect(onToggle).toHaveBeenNthCalledWith(1, "p-0");
  });

  it("shows one quiet green line when everything is done", () => {
    renderWithProviders(
      <ChecklistTab checklist={list([true, true])} profileName={null} onToggle={vi.fn()} />,
    );

    expect(screen.getByTestId("checklist-all-done")).toHaveTextContent(t.allDone);
    expect(screen.getByTestId("checklist-summary")).toHaveTextContent("2 of 2 done");
  });

  it("shows the empty state, with no progress bar, for a session with no items", () => {
    renderWithProviders(
      <ChecklistTab checklist={list([])} profileName="Acme" onToggle={vi.fn()} />,
    );

    expect(screen.getByText(t.emptyTitle)).toBeInTheDocument();
    expect(screen.getByText(t.emptyBody)).toBeInTheDocument();
    expect(screen.getByTestId("checklist-summary")).toHaveTextContent(t.summaryEmpty);
    expect(screen.queryByTestId("checklist-progress")).toBeNull();
  });

  it("does not clip a long item", () => {
    const long = "A very long reminder. ".repeat(40).trim();
    renderWithProviders(
      <ChecklistTab
        checklist={{
          items: [{ id: "s-1", text: long, done: false, source: "session" }],
          done: 0,
          total: 1,
        }}
        profileName={null}
        onToggle={vi.fn()}
      />,
    );

    expect(screen.getByTestId("checklist-row")).toHaveTextContent(long);
  });
});

describe("AddReminder", () => {
  it("adds the trimmed line on Enter and clears the input", async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    renderWithProviders(<AddReminder onAdd={onAdd} />);

    const input = screen.getByRole("textbox", { name: t.addPlaceholder });
    await user.type(input, "  Confirm the date {Enter}");

    expect(onAdd).toHaveBeenCalledWith("Confirm the date");
    expect(input).toHaveValue("");
  });

  it("ignores an empty line", async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    renderWithProviders(<AddReminder onAdd={onAdd} />);

    await user.type(screen.getByRole("textbox"), "   {Enter}");

    expect(onAdd).not.toHaveBeenCalled();
  });
});
