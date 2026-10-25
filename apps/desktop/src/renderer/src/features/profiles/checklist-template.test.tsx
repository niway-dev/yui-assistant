import { useState } from "react";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@renderer/test/render";
import { installFakeApi } from "@renderer/test/fake-api";
import { ChecklistTemplate } from "./checklist-template";

function setup(text: string, props: { disabled?: boolean; onFlush?: () => void } = {}) {
  installFakeApi({});
  const onChange = vi.fn();
  renderWithProviders(<ChecklistTemplate text={text} onChange={onChange} {...props} />);
  return onChange;
}

const ADD = "Add an item and press Enter";

describe("ChecklistTemplate", () => {
  it("renders one row per line", () => {
    setup("- one\n- two\n- two\n");
    expect(screen.getAllByRole("textbox")).toHaveLength(4); // 3 items + add row
    expect(screen.getAllByDisplayValue("two")).toHaveLength(2);
  });

  it("renders only the add row for an empty text", () => {
    setup("");
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(screen.getByPlaceholderText(ADD)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Remove item/ })).toBeNull();
  });

  it("editing an item calls onChange with the new text and keeps the others", async () => {
    const user = userEvent.setup();
    const onChange = setup("- one\n- two\n");
    await user.type(screen.getByDisplayValue("two"), "!");
    expect(onChange).toHaveBeenLastCalledWith("- one\n- two!\n");
  });

  it("Enter in the add row appends the item and clears the input", async () => {
    const user = userEvent.setup();
    installFakeApi({});
    function Host() {
      const [text, setText] = useState("- one\n");
      return <ChecklistTemplate text={text} onChange={setText} />;
    }
    renderWithProviders(<Host />);
    const add = screen.getByPlaceholderText(ADD);
    await user.type(add, "  three {Enter}");
    expect(screen.getByDisplayValue("three")).toBeInTheDocument();
    expect(add).toHaveValue("");
    expect(add).toHaveFocus();
    await user.type(add, "{Enter}"); // empty: no new row
    expect(screen.getAllByRole("textbox")).toHaveLength(3);
  });

  it("Move up / Move down reorder and are disabled at the ends", async () => {
    const user = userEvent.setup();
    const onChange = setup("- a\n- b\n- c\n");
    const upA = screen.getByRole("button", { name: "Move up: a" });
    const downC = screen.getByRole("button", { name: "Move down: c" });
    const upB = screen.getByRole("button", { name: "Move up: b" });
    expect(upA).toBeDisabled();
    expect(downC).toBeDisabled();
    expect(upB).toBeEnabled();
    await user.click(upB);
    expect(onChange).toHaveBeenLastCalledWith("- b\n- a\n- c\n");
  });

  it("Move down swaps with the next item", async () => {
    const user = userEvent.setup();
    const onChange = setup("- a\n- b\n- c\n");
    await user.click(screen.getByRole("button", { name: "Move down: a" }));
    expect(onChange).toHaveBeenLastCalledWith("- b\n- a\n- c\n");
  });

  it("falls back to the index in button names when an item is empty", () => {
    setup("- a\n- \n");
    expect(screen.getByRole("button", { name: "Move up 2" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove item 2" })).toBeInTheDocument();
  });

  function Host({ initial }: { initial: string }) {
    const [text, setText] = useState(initial);
    return <ChecklistTemplate text={text} onChange={setText} />;
  }

  it("keeps focus on the moved row's input after a move", async () => {
    const user = userEvent.setup();
    installFakeApi({});
    renderWithProviders(<Host initial={"- a\n- b\n- c\n"} />);
    await user.click(screen.getByRole("button", { name: "Move up: b" }));
    expect(screen.getAllByDisplayValue("b")[0]).toHaveFocus();
    expect(screen.getAllByRole("textbox")[0]).toHaveValue("b");
    await user.click(screen.getByRole("button", { name: "Move down: b" }));
    expect(screen.getAllByRole("textbox")[1]).toHaveValue("b");
    expect(screen.getAllByRole("textbox")[1]).toHaveFocus();
  });

  it("after Remove focuses the next row's input, or the add row for the last", async () => {
    const user = userEvent.setup();
    installFakeApi({});
    renderWithProviders(<Host initial={"- a\n- b\n"} />);
    await user.click(screen.getByRole("button", { name: "Remove item: a" }));
    expect(screen.getByDisplayValue("b")).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Remove item: b" }));
    expect(screen.getByPlaceholderText(ADD)).toHaveFocus();
  });

  it("blur of the add row commits a non-empty draft, then flushes", async () => {
    const user = userEvent.setup();
    const onFlush = vi.fn();
    const onChange = setup("- a\n", { onFlush });
    const add = screen.getByPlaceholderText(ADD);
    await user.type(add, "new one");
    await user.tab();
    expect(onChange).toHaveBeenLastCalledWith("- a\n- new one\n");
    expect(add).toHaveValue("");
    expect(onFlush).toHaveBeenCalled();
  });

  it("Remove drops the row", async () => {
    const user = userEvent.setup();
    const onChange = setup("- a\n- b\n");
    await user.click(screen.getByRole("button", { name: "Remove item: a" }));
    expect(onChange).toHaveBeenLastCalledWith("- b\n");
  });

  it("blur of an item calls onFlush", async () => {
    const user = userEvent.setup();
    const onFlush = vi.fn();
    setup("- a\n", { onFlush });
    await user.click(screen.getByDisplayValue("a"));
    await user.tab();
    expect(onFlush).toHaveBeenCalled();
  });

  it("serializes the markers checklist.ts accepts back to plain '- item' lines", async () => {
    const user = userEvent.setup();
    const onChange = setup("* star\n- [ ] open\n- [x] done\n\nnot an item\n- plain\n");
    expect(screen.getAllByRole("textbox")).toHaveLength(5);
    await user.type(screen.getByDisplayValue("plain"), "{Backspace}");
    expect(onChange).toHaveBeenLastCalledWith("- star\n- open\n- done\n- plai\n");
  });

  it("disables every control when disabled", () => {
    setup("- a\n- b\n", { disabled: true });
    for (const box of screen.getAllByRole("textbox")) expect(box).toBeDisabled();
    for (const button of screen.getAllByRole("button")) expect(button).toBeDisabled();
    expect(within(document.body).getAllByRole("button")).toHaveLength(6);
  });
});
