import { useState, type ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { expectSelectValue, openSelect, selectOption } from "@renderer/test/select";
import { Select, SelectOption, type SelectChangeEvent } from "./select";

function Harness({
  initial = "dark",
  disabled,
  onChange,
  children,
}: {
  initial?: string;
  disabled?: boolean;
  onChange?: (event: SelectChangeEvent) => void;
  children?: ReactNode;
}) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <button type="button">before</button>
      <Select
        value={value}
        aria-label="Theme"
        disabled={disabled}
        onChange={(event) => {
          onChange?.(event);
          setValue(event.target.value);
        }}
      >
        {children ?? (
          <>
            <option value="system">System</option>
            <option value="light" disabled>
              Light
            </option>
            <option value="dark">Dark</option>
            <option value="dim">Dim</option>
          </>
        )}
      </Select>
      <button type="button">after</button>
    </>
  );
}

const trigger = () => screen.getByRole("combobox", { name: "Theme" });
const option = (name: string) => screen.getByRole("option", { name });

describe("Select — closed trigger", () => {
  it("shows the selected label, exposes the value and is collapsed", () => {
    render(<Harness />);

    expect(trigger()).toHaveTextContent("Dark");
    expect(trigger()).toHaveAttribute("aria-expanded", "false");
    expect(trigger()).toHaveAttribute("aria-haspopup", "listbox");
    expectSelectValue(trigger(), "dark");
  });

  it("is empty when the value matches no option", () => {
    render(<Harness initial="missing" />);

    expect(trigger()).toHaveTextContent("");
    expectSelectValue(trigger(), "missing");
  });

  it("renders no native select or option element, open or closed", async () => {
    const user = userEvent.setup();
    const { container } = render(<Harness />);
    await user.click(trigger());

    expect(document.querySelector("select, option")).toBeNull();
    expect(container.querySelector("select, option")).toBeNull();
  });

  it("accepts SelectOption children as well as option children", async () => {
    const user = userEvent.setup();
    render(
      <Harness initial="b">
        <SelectOption value="a">Alpha</SelectOption>
        <SelectOption value="b">Beta</SelectOption>
      </Harness>,
    );

    expect(trigger()).toHaveTextContent("Beta");
    await user.click(trigger());
    expect(screen.getAllByRole("option").map((item) => item.textContent)).toEqual([
      "Alpha",
      "Beta",
    ]);
  });
});

describe("Select — opening", () => {
  it("opens on click, links the list with aria-controls and puts focus on the selected option", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(trigger());

    const list = screen.getByRole("listbox", { name: "Theme" });
    expect(trigger()).toHaveAttribute("aria-expanded", "true");
    expect(trigger()).toHaveAttribute("aria-controls", list.id);
    expect(option("Dark")).toHaveFocus();
    expect(option("Dark")).toHaveAttribute("aria-selected", "true");
    expect(option("Dark")).toHaveAttribute("data-value", "dark");
  });

  it.each([
    ["Enter", "{Enter}", "Dark"],
    ["Space", " ", "Dark"],
    ["ArrowDown", "{ArrowDown}", "Dark"],
    ["Alt+ArrowDown", "{Alt>}{ArrowDown}{/Alt}", "Dark"],
    ["ArrowUp", "{ArrowUp}", "Dark"],
    ["Home", "{Home}", "System"],
    ["End", "{End}", "Dim"],
    ["a printable character", "d", "Dark"],
  ])("opens from the trigger with %s", async (_name, keys, focused) => {
    const user = userEvent.setup();
    render(<Harness />);
    trigger().focus();

    await user.keyboard(keys);

    expect(trigger()).toHaveAttribute("aria-expanded", "true");
    expect(option(focused)).toHaveFocus();
  });

  it("ArrowUp on a select with no selection opens on the last option", async () => {
    const user = userEvent.setup();
    render(<Harness initial="none" />);
    trigger().focus();

    await user.keyboard("{ArrowUp}");

    expect(option("Dim")).toHaveFocus();
  });

  it("a typed letter opens with focus on the first option starting with it", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    trigger().focus();

    await user.keyboard("s");

    expect(option("System")).toHaveFocus();
  });

  it("toggles closed when the trigger is clicked again", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(trigger());
    await user.click(trigger());

    expect(screen.queryByRole("listbox")).toBeNull();
    expect(trigger()).toHaveAttribute("aria-expanded", "false");
    expect(trigger()).toHaveFocus();
  });
});

describe("Select — keyboard inside the list", () => {
  it("moves with the arrows (wrapping), Home and End, skipping the disabled option", async () => {
    const user = userEvent.setup();
    render(<Harness initial="system" />);
    await user.click(trigger());

    await user.keyboard("{ArrowDown}");
    expect(option("Dark")).toHaveFocus();
    await user.keyboard("{End}");
    expect(option("Dim")).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(option("System")).toHaveFocus();
    await user.keyboard("{ArrowUp}");
    expect(option("Dim")).toHaveFocus();
    await user.keyboard("{Home}");
    expect(option("System")).toHaveFocus();
  });

  it("type-ahead moves focus to the option starting with the typed text", async () => {
    const user = userEvent.setup();
    render(<Harness initial="system" />);
    await user.click(trigger());

    await user.keyboard("di");

    expect(option("Dim")).toHaveFocus();
  });

  it("chooses the focused option with Enter, closes and returns focus to the trigger", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await user.click(trigger());

    await user.keyboard("{ArrowDown}{Enter}");

    expect(onChange).toHaveBeenCalledWith({ target: { value: "dim" } });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(trigger()).toHaveFocus();
    expectSelectValue(trigger(), "dim");
    expect(trigger()).toHaveTextContent("Dim");
  });

  it("chooses the focused option with Space", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await user.click(trigger());

    await user.keyboard("{Home} ");

    expect(onChange).toHaveBeenCalledWith({ target: { value: "system" } });
    expect(trigger()).toHaveFocus();
  });

  it("Escape closes without changing and returns focus to the trigger", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await user.click(trigger());
    await user.keyboard("{ArrowDown}");

    await user.keyboard("{Escape}");

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(trigger()).toHaveFocus();
    expectSelectValue(trigger(), "dark");
  });

  it("does not let Escape reach a parent that listens for it", async () => {
    const user = userEvent.setup();
    const onParentKey = vi.fn();
    render(
      // eslint-disable-next-line jsx-a11y/no-static-element-interactions
      <div onKeyDown={onParentKey}>
        <Harness />
      </div>,
    );
    await user.click(trigger());

    await user.keyboard("{Escape}");

    expect(onParentKey).not.toHaveBeenCalled();
  });

  it("Tab commits the focused option and lets focus move on from the trigger", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await user.click(trigger());
    await user.keyboard("{ArrowDown}");

    // `fireEvent` returns false when the keydown was default-prevented: Tab must
    // not be, and the trigger must already hold focus so the browser's own Tab
    // moves on from it rather than from the closing list.
    const notPrevented = fireEvent.keyDown(document.activeElement!, { key: "Tab" });

    expect(notPrevented).toBe(true);
    expect(onChange).toHaveBeenCalledWith({ target: { value: "dim" } });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(trigger()).toHaveFocus();
  });
});

describe("Select — choosing and dismissing", () => {
  it("clicking an option fires onChange with a native-shaped event and closes", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    await selectOption(user, trigger(), "system");

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ target: { value: "system" } });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(trigger()).toHaveFocus();
  });

  it("choosing the current value fires nothing", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    await selectOption(user, trigger(), "dark");

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("a disabled option is inert for the mouse and the keys", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const list = await openSelect(user, trigger());

    expect(list.getByRole("option", { name: "Light" })).toHaveAttribute("aria-disabled", "true");
    await user.click(list.getByRole("option", { name: "Light" }));
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    await user.keyboard("l");
    expect(option("Dark")).toHaveFocus();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("a click outside closes without changing and without stealing focus back", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await user.click(trigger());

    await user.click(screen.getByRole("button", { name: "after" }));

    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "after" })).toHaveFocus();
  });

  it("closes when the window is resized, loses focus or an ancestor scrolls", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    for (const dismiss of [
      () => fireEvent(window, new Event("resize")),
      () => fireEvent(window, new Event("blur")),
      () => fireEvent.scroll(document.body),
    ]) {
      await user.click(trigger());
      expect(screen.getByRole("listbox")).toBeInTheDocument();
      dismiss();
      expect(screen.queryByRole("listbox")).toBeNull();
    }
  });

  it("stays open when the list itself scrolls", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(trigger());

    fireEvent.scroll(screen.getByRole("listbox"));

    expect(screen.getByRole("listbox")).toBeInTheDocument();
  });
});

describe("Select — disabled", () => {
  it("never opens", async () => {
    const user = userEvent.setup();
    render(<Harness disabled />);

    await user.click(trigger());
    trigger().focus();
    await user.keyboard("{ArrowDown}{Enter}");

    expect(trigger()).toBeDisabled();
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});

describe("Select — the list is drawn in this window", () => {
  it("is portalled into the document body, outside the trigger's container", async () => {
    const user = userEvent.setup();
    const { container } = render(<Harness />);

    await user.click(trigger());

    const list = screen.getByRole("listbox");
    expect(container.contains(list)).toBe(false);
    expect(document.body.contains(list)).toBe(true);
  });

  it("hangs over a trigger near the bottom edge, with no top edge left over", async () => {
    // A trigger 40px above the window's bottom: the list cannot fit below it.
    const user = userEvent.setup();
    render(<Harness />);
    const rect = { top: 660, bottom: 692, left: 200, width: 180, height: 32, right: 380 };
    vi.spyOn(trigger(), "getBoundingClientRect").mockReturnValue({
      ...rect,
      x: rect.left,
      y: rect.top,
      toJSON: () => rect,
    });
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(700);
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(1000);

    await user.click(trigger());

    const popover = screen.getByRole("listbox").parentElement as HTMLElement;
    expect(popover).toHaveAttribute("data-placement", "above");
    // Without `top: auto` the stylesheet's `top: 0` would still apply and the
    // list would be stretched down from the window's top edge.
    expect(popover.style.top).toBe("auto");
    expect(popover.style.bottom).toBe("44px");
  });
});
