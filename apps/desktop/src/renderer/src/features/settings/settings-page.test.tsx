import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { SettingsPage } from "./settings-page";

describe("SettingsPage", () => {
  beforeEach(() => {
    installFakeApi();
  });

  it("shows the persisted preferences as the selected options", () => {
    renderWithProviders(<SettingsPage />, { locale: "es", theme: "dark" });

    expect(screen.getByLabelText("Idioma")).toHaveValue("es");
    expect(screen.getByLabelText("Tema")).toHaveValue("dark");
  });

  /**
   * The whole point of routing the locale through the main process: switching it
   * here has to re-render the UI in the new language, not just persist a value.
   */
  it("re-renders in the new language when the locale changes", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettingsPage />);

    await user.selectOptions(screen.getByLabelText("Language"), "es");

    expect(await screen.findByLabelText("Idioma")).toBeInTheDocument();
  });

  it("persists a theme change through the bridge", async () => {
    const user = userEvent.setup();
    const state = installFakeApi();
    renderWithProviders(<SettingsPage />);

    await user.selectOptions(screen.getByLabelText("Theme"), "dark");

    expect(state.settings.theme).toBe("dark");
  });

  /**
   * docs/adr/0008-debug-capture-visibility-toggle.md: the checkbox is the
   * one renderer-reachable path to `overlay:set-capture-visible` — this
   * pins that it round-trips through the bridge like every other setting,
   * not just that the checkbox visually toggles.
   */
  it("starts unchecked (protected) and toggling it calls the overlay bridge", async () => {
    const user = userEvent.setup();
    const state = installFakeApi();
    renderWithProviders(<SettingsPage />);

    const toggle = await screen.findByLabelText("Show overlay in screen captures");
    expect(toggle).not.toBeChecked();

    await user.click(toggle);

    expect(toggle).toBeChecked();
    expect(state.captureVisible).toBe(true);
  });
});
