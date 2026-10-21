import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Listbox, typeAheadMatch, type ListboxInitialFocus } from "./listbox";

const FRUIT = ["Apple", "Apricot", "Banana", "Blueberry", "Cherry"];

function Fixture({
  names = FRUIT,
  selected,
  disabled = [],
  initialFocus,
  onDismiss,
  onSelect,
}: {
  names?: string[];
  selected?: string;
  disabled?: string[];
  initialFocus?: ListboxInitialFocus;
  onDismiss?: () => void;
  onSelect?: (option: HTMLElement) => void;
}) {
  return (
    <Listbox label="Fruit" initialFocus={initialFocus} onDismiss={onDismiss} onSelect={onSelect}>
      {names.map((name) => (
        <div
          key={name}
          role="option"
          tabIndex={-1}
          aria-selected={name === selected}
          aria-disabled={disabled.includes(name) || undefined}
        >
          {name}
        </div>
      ))}
    </Listbox>
  );
}

const option = (name: string) => screen.getByRole("option", { name });

describe("Listbox — keyboard", () => {
  it("puts focus on the selected option when the list appears", () => {
    render(<Fixture selected="Banana" />);
    expect(option("Banana")).toHaveFocus();
  });

  it("falls back to the first option when none is selected", () => {
    render(<Fixture />);
    expect(option("Apple")).toHaveFocus();
  });

  it("moves between options with the arrow keys, wrapping at both ends", async () => {
    const user = userEvent.setup();
    render(<Fixture />);

    await user.keyboard("{ArrowUp}");
    expect(option("Cherry")).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(option("Apple")).toHaveFocus();
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(option("Banana")).toHaveFocus();
  });

  it("jumps to the first and last option with Home and End", async () => {
    const user = userEvent.setup();
    render(<Fixture selected="Banana" />);

    await user.keyboard("{End}");
    expect(option("Cherry")).toHaveFocus();
    await user.keyboard("{Home}");
    expect(option("Apple")).toHaveFocus();
  });

  it("moves ten options with PageDown and PageUp, stopping at the ends", async () => {
    const user = userEvent.setup();
    const names = Array.from(
      { length: 25 },
      (_, index) => `Item ${String(index).padStart(2, "0")}`,
    );
    render(<Fixture names={names} />);

    await user.keyboard("{PageDown}");
    expect(option("Item 10")).toHaveFocus();
    await user.keyboard("{PageDown}{PageDown}");
    expect(option("Item 24")).toHaveFocus();
    await user.keyboard("{PageUp}");
    expect(option("Item 14")).toHaveFocus();
    await user.keyboard("{PageUp}{PageUp}");
    expect(option("Item 00")).toHaveFocus();
  });

  it("skips disabled options", async () => {
    const user = userEvent.setup();
    render(<Fixture disabled={["Apricot"]} />);

    await user.keyboard("{ArrowDown}");
    expect(option("Banana")).toHaveFocus();
    await user.keyboard("{Home}{End}");
    expect(option("Cherry")).toHaveFocus();
  });

  it("chooses the focused option with Enter and with Space, by clicking it", async () => {
    const user = userEvent.setup();
    const clicked: string[] = [];
    render(
      <Listbox label="Fruit">
        {["Apple", "Banana"].map((name) => (
          <div key={name} role="option" tabIndex={-1} onClick={() => clicked.push(name)}>
            {name}
          </div>
        ))}
      </Listbox>,
    );

    await user.keyboard("{Enter}");
    await user.keyboard("{ArrowDown} ");

    expect(clicked).toEqual(["Apple", "Banana"]);
  });

  it("calls onDismiss on Escape, and does nothing when it is not given", async () => {
    const user = userEvent.setup();
    const onDismiss = vi.fn();
    const { unmount } = render(<Fixture onDismiss={onDismiss} />);
    await user.keyboard("{Escape}");
    expect(onDismiss).toHaveBeenCalledTimes(1);
    unmount();

    render(<Fixture />);
    await user.keyboard("{Escape}");
    expect(option("Apple")).toHaveFocus();
  });

  it("hands the focused option to onSelect on Tab, without stopping the Tab", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<Fixture selected="Banana" onSelect={onSelect} />);

    await user.keyboard("{Tab}");

    expect(onSelect).toHaveBeenCalledWith(option("Banana"));
  });
});

describe("Listbox — type-ahead", () => {
  it("moves to the next option starting with the typed character, cycling on repeats", async () => {
    const user = userEvent.setup();
    render(<Fixture />);

    await user.keyboard("b");
    expect(option("Banana")).toHaveFocus();
    await user.keyboard("b");
    expect(option("Blueberry")).toHaveFocus();
    await user.keyboard("b");
    expect(option("Banana")).toHaveFocus();
  });

  it("narrows with a prefix typed in quick succession", async () => {
    const user = userEvent.setup();
    render(<Fixture />);

    await user.keyboard("bl");
    expect(option("Blueberry")).toHaveFocus();
  });

  it("starts a new search once the pause is long enough", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      render(<Fixture />);

      await user.keyboard("b");
      vi.advanceTimersByTime(600);
      await user.keyboard("c");
      expect(option("Cherry")).toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves focus where it is when nothing matches", async () => {
    const user = userEvent.setup();
    render(<Fixture selected="Banana" />);

    await user.keyboard("z");
    expect(option("Banana")).toHaveFocus();
  });

  it("ignores disabled options", async () => {
    const user = userEvent.setup();
    render(<Fixture disabled={["Banana"]} />);

    await user.keyboard("b");
    expect(option("Blueberry")).toHaveFocus();
  });
});

describe("Listbox — first focus", () => {
  it("can start on the first option, the last one, or the one a typed prefix names", () => {
    const { unmount } = render(<Fixture selected="Banana" initialFocus="last" />);
    expect(option("Cherry")).toHaveFocus();
    unmount();

    const second = render(<Fixture selected="Banana" initialFocus="first" />);
    expect(option("Apple")).toHaveFocus();
    second.unmount();

    render(<Fixture initialFocus={{ typed: "bl" }} />);
    expect(option("Blueberry")).toHaveFocus();
  });
});

describe("typeAheadMatch", () => {
  it("returns null for empty text and for no match", () => {
    expect(typeAheadMatch(FRUIT, 0, "")).toBeNull();
    expect(typeAheadMatch(FRUIT, 0, "z")).toBeNull();
  });

  it("is case-insensitive", () => {
    expect(typeAheadMatch(FRUIT, -1, "CH")).toBe(4);
  });
});
