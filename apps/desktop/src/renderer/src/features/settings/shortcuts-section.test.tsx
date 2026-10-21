import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { ShortcutsSection } from "./shortcuts-section";

/**
 * Exercises the real `@tanstack/react-hotkeys` `useHotkeyRecorder` against a
 * real `document`-level `keydown` (its actual capture mechanism — see
 * `node_modules/@tanstack/hotkeys/src/hotkey-recorder.ts`), not a mock, so
 * these tests pin the actual installed package's behaviour rather than an
 * assumption about it.
 */
describe("ShortcutsSection recording flow", () => {
  it("suspends on entering record mode and resumes after a successful capture, updating the binding", async () => {
    const user = userEvent.setup();
    const state = installFakeApi();
    renderWithProviders(<ShortcutsSection />);

    await user.click(screen.getAllByRole("button", { name: "Change" })[0]!);
    expect(state.suspendCalls).toBe(1);
    expect(state.resumeCalls).toBe(0);

    fireEvent.keyDown(document, { key: "m", code: "KeyM", altKey: true });

    await waitFor(() => expect(state.resumeCalls).toBe(1));
    expect(state.shortcuts.togglePanel).toBe("Alt+M");
  });

  it("resumes on Escape (cancel) without changing the persisted binding", async () => {
    const user = userEvent.setup();
    const state = installFakeApi();
    renderWithProviders(<ShortcutsSection />);
    const original = state.shortcuts.togglePanel;

    await user.click(screen.getAllByRole("button", { name: "Change" })[0]!);
    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(() => expect(state.resumeCalls).toBe(1));
    expect(state.shortcuts.togglePanel).toBe(original);
  });

  it("resumes when the Cancel button is clicked, without changing the persisted binding", async () => {
    const user = userEvent.setup();
    const state = installFakeApi();
    renderWithProviders(<ShortcutsSection />);
    const original = state.shortcuts.togglePanel;

    await user.click(screen.getAllByRole("button", { name: "Change" })[0]!);
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(state.resumeCalls).toBe(1));
    expect(state.shortcuts.togglePanel).toBe(original);
  });

  it("still resumes when the captured combo has no modifier — a stuck-suspended state would break every shortcut", async () => {
    const user = userEvent.setup();
    const state = installFakeApi();
    renderWithProviders(<ShortcutsSection />);
    const original = state.shortcuts.togglePanel;

    await user.click(screen.getAllByRole("button", { name: "Change" })[0]!);
    fireEvent.keyDown(document, { key: "a", code: "KeyA" });

    await waitFor(() => expect(state.resumeCalls).toBe(1));
    // recordedHotkeyToAccelerator rejects a bare key, so nothing was persisted.
    expect(state.shortcuts.togglePanel).toBe(original);
  });

  it("disables every other row's Record button while one row is recording", async () => {
    const user = userEvent.setup();
    installFakeApi();
    renderWithProviders(<ShortcutsSection />);

    const recordButtons = screen.getAllByRole("button", { name: "Change" });
    await user.click(recordButtons[0]!);

    for (const button of screen.getAllByRole("button", { name: "Change" })) {
      expect(button).toBeDisabled();
    }
  });

  it("draws one row per shortcut with a keycap and the global footnote", () => {
    installFakeApi();
    renderWithProviders(<ShortcutsSection />);

    expect(screen.getByTestId("settings-shortcuts-card")).toBeInTheDocument();
    expect(screen.getByTestId("settings-shortcut-togglePanel")).toBeInTheDocument();
    expect(screen.getByTestId("settings-shortcut-askAboutTheCall")).toBeInTheDocument();
    expect(screen.getByTestId("settings-shortcut-captureScreenshot")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Change" })).toHaveLength(3);
    expect(screen.getByText("Global: they work while another app has focus.")).toBeInTheDocument();
  });

  it("shows a warning next to a binding whose status reads unregistered", () => {
    installFakeApi({ shortcutStatus: { togglePanel: false } });
    renderWithProviders(<ShortcutsSection />, undefined, false, false, undefined, {
      togglePanel: false,
      askAboutTheCall: true,
      captureScreenshot: true,
    });

    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});
