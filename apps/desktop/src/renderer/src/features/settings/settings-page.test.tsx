import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SHORTCUT_DEFINITIONS, type AppSettings, type ShortcutSettings } from "@shared/types";
import { beforeEach, describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { SettingsPage } from "./settings-page";

const SHORTCUTS: ShortcutSettings = Object.fromEntries(
  SHORTCUT_DEFINITIONS.map((definition) => [definition.action, definition.macAccelerator]),
) as ShortcutSettings;

function settings(patch: Partial<AppSettings> = {}): AppSettings {
  return { locale: "en", theme: "system", shortcuts: SHORTCUTS, ...patch };
}

describe("SettingsPage", () => {
  beforeEach(() => {
    installFakeApi();
  });

  it("shows the persisted preferences as the selected options", () => {
    renderWithProviders(<SettingsPage />, settings({ locale: "es", theme: "dark" }));

    expect(screen.getByLabelText("Idioma")).toHaveValue("es");
    expect(screen.getByLabelText("Tema")).toHaveValue("dark");
  });

  /**
   * The whole point of routing the locale through the main process: switching it
   * here has to re-render the UI in the new language, not just persist a value.
   */
  it("re-renders in the new language when the locale changes", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettingsPage />, settings());

    await user.selectOptions(screen.getByLabelText("Language"), "es");

    expect(await screen.findByLabelText("Idioma")).toBeInTheDocument();
  });

  it("persists a theme change through the bridge", async () => {
    const user = userEvent.setup();
    const state = installFakeApi();
    renderWithProviders(<SettingsPage />, settings());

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
    renderWithProviders(<SettingsPage />, settings());

    const toggle = await screen.findByLabelText("Show overlay in screen captures");
    expect(toggle).not.toBeChecked();

    await user.click(toggle);

    expect(toggle).toBeChecked();
    expect(state.captureVisible).toBe(true);
  });

  /**
   * docs/execution-plan.md Phase 3: the click-through checkbox is the direct,
   * mouse-driven alternative to the bindable toggleClickThrough shortcut —
   * same round-trip contract as the capture-visibility checkbox above.
   */
  it("starts unchecked and toggling click-through calls the overlay bridge", async () => {
    const user = userEvent.setup();
    const state = installFakeApi();
    renderWithProviders(<SettingsPage />, settings());

    const toggle = await screen.findByLabelText("Click-through", { exact: false });
    expect(toggle).not.toBeChecked();

    await user.click(toggle);

    expect(toggle).toBeChecked();
    expect(state.clickThrough).toBe(true);
  });

  it("renders a row for every shortcut definition, showing its current binding", () => {
    renderWithProviders(<SettingsPage />, settings(), false, false, {
      ...SHORTCUTS,
      toggleClickThrough: "CommandOrControl+K",
    });

    expect(screen.getByText("Move overlay up")).toBeInTheDocument();
    expect(screen.getByText("Move overlay down")).toBeInTheDocument();
    expect(screen.getByText("Move overlay left")).toBeInTheDocument();
    expect(screen.getByText("Move overlay right")).toBeInTheDocument();
    expect(screen.getByText("Toggle visibility")).toBeInTheDocument();
    expect(screen.getByText("Toggle click-through")).toBeInTheDocument();
    expect(screen.getByText("Ctrl/⌘ + K")).toBeInTheDocument();
  });

  it("shows a warning next to a binding that failed to register", () => {
    renderWithProviders(<SettingsPage />, settings(), false, false, SHORTCUTS, {
      moveOverlayUp: false,
      moveOverlayDown: true,
      moveOverlayLeft: true,
      moveOverlayRight: true,
      toggleVisibility: true,
      toggleClickThrough: true,
    });

    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });
});
