import { within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { expect } from "vitest";

/** Opens the in-window `Select` and returns queries scoped to its list. */
export async function openSelect(user: UserEvent, combobox: HTMLElement) {
  await user.click(combobox);
  const list = document.getElementById(combobox.getAttribute("aria-controls") ?? "");
  if (!list) throw new Error("The select did not open a list.");
  return within(list);
}

/** Chooses the option whose value is `value`, the way a person clicks it. */
export async function selectOption(user: UserEvent, combobox: HTMLElement, value: string) {
  const list = await openSelect(user, combobox);
  const option = list
    .getAllByRole("option", { hidden: true })
    .find((candidate) => candidate.getAttribute("data-value") === value);
  if (!option) throw new Error(`The select has no option with value "${value}".`);
  await user.click(option);
}

/** The in-window `Select`'s counterpart of `toHaveValue`. */
export function expectSelectValue(combobox: HTMLElement, value: string) {
  expect(combobox).toHaveAttribute("data-value", value);
}
