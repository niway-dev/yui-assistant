import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Switch } from "./settings-primitives";

function ControlledSwitch({ initial = false }: { initial?: boolean }) {
  const [checked, setChecked] = useState(initial);
  return <Switch checked={checked} onCheckedChange={setChecked} label="Open at login" />;
}

describe("Switch", () => {
  it("is a named switch that reports and flips its state", async () => {
    const user = userEvent.setup();
    render(<ControlledSwitch />);

    const toggle = screen.getByRole("switch", { name: "Open at login" });
    expect(toggle).toHaveAttribute("aria-checked", "false");

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "true");

    await user.keyboard(" ");
    expect(toggle).toHaveAttribute("aria-checked", "false");
  });

  it("does not report a change while disabled", async () => {
    const user = userEvent.setup();
    const onCheckedChange = vi.fn();
    render(<Switch checked onCheckedChange={onCheckedChange} label="Visible" disabled />);

    await user.click(screen.getByRole("switch", { name: "Visible" }));

    expect(onCheckedChange).not.toHaveBeenCalled();
    expect(screen.getByRole("switch", { name: "Visible" })).toBeChecked();
  });
});
