import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { YuiFace } from "./yui-face";

describe("YuiFace", () => {
  it("is decorative by default and named when a label is given", () => {
    const { container, rerender } = render(<YuiFace />);
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");

    rerender(<YuiFace label="Thinking" state="thinking" />);
    expect(screen.getByRole("img", { name: "Thinking" })).toBeInTheDocument();
  });

  it("carries its state and tone as data attributes for the stylesheet", () => {
    const { container } = render(<YuiFace state="failed" tone="pink" />);
    const svg = container.querySelector("svg");
    expect(svg).toHaveAttribute("data-state", "failed");
    expect(svg).toHaveAttribute("data-tone", "pink");
  });

  it("defaults to the idle state", () => {
    const { container } = render(<YuiFace />);
    expect(container.querySelector("svg")).toHaveAttribute("data-state", "idle");
  });
});
