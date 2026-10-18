import { beforeEach, describe, expect, it } from "vitest";
import { initSiteNav } from "./site-nav";

beforeEach(() => {
  document.body.innerHTML = `
    <button data-menu-toggle aria-expanded="false" aria-controls="m"
      aria-label="Open menu" data-label-open="Open menu" data-label-close="Close menu"></button>
    <nav id="m" data-menu-panel hidden><a href="/en#use-cases">Use cases</a></nav>
    <a data-locale-switch href="/es">ES</a>`;
  initSiteNav();
});

describe("site-nav", () => {
  it("opens and closes the menu from the button, swapping the label", () => {
    const button = document.querySelector<HTMLButtonElement>("[data-menu-toggle]")!;
    const panel = document.querySelector<HTMLElement>("[data-menu-panel]")!;

    button.click();
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(button).toHaveAttribute("aria-label", "Close menu");
    expect(panel.hidden).toBe(false);

    button.click();
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(panel.hidden).toBe(true);
  });

  it("closes on Escape and when a link in the panel is chosen", () => {
    const button = document.querySelector<HTMLButtonElement>("[data-menu-toggle]")!;
    const panel = document.querySelector<HTMLElement>("[data-menu-panel]")!;

    button.click();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(panel.hidden).toBe(true);

    button.click();
    panel.addEventListener("click", (event) => event.preventDefault()); // jsdom cannot navigate
    panel.querySelector("a")!.click();
    expect(panel.hidden).toBe(true);
  });
});
