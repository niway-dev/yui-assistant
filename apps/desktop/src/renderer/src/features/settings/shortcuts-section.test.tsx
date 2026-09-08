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

    await user.click(screen.getAllByRole("button", { name: "Record" })[0]!);
    expect(state.suspendCalls).toBe(1);
    expect(state.resumeCalls).toBe(0);

    fireEvent.keyDown(document, { key: "m", code: "KeyM", altKey: true });

    await waitFor(() => expect(state.resumeCalls).toBe(1));
    expect(state.shortcuts.moveWidgetUp).toBe("Alt+M");
  });

  it("resumes on Escape (cancel) without changing the persisted binding", async () => {
    const user = userEvent.setup();
    const state = installFakeApi();
    renderWithProviders(<ShortcutsSection />);
    const original = state.shortcuts.moveWidgetUp;

    await user.click(screen.getAllByRole("button", { name: "Record" })[0]!);
    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(() => expect(state.resumeCalls).toBe(1));
    expect(state.shortcuts.moveWidgetUp).toBe(original);
  });

  it("resumes when the Cancel button is clicked, without changing the persisted binding", async () => {
    const user = userEvent.setup();
    const state = installFakeApi();
    renderWithProviders(<ShortcutsSection />);
    const original = state.shortcuts.moveWidgetUp;

    await user.click(screen.getAllByRole("button", { name: "Record" })[0]!);
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(state.resumeCalls).toBe(1));
    expect(state.shortcuts.moveWidgetUp).toBe(original);
  });

  it("still resumes when the captured combo has no modifier — a stuck-suspended state would break every shortcut", async () => {
    const user = userEvent.setup();
    const state = installFakeApi();
    renderWithProviders(<ShortcutsSection />);
    const original = state.shortcuts.moveWidgetUp;

    await user.click(screen.getAllByRole("button", { name: "Record" })[0]!);
    fireEvent.keyDown(document, { key: "a", code: "KeyA" });

    await waitFor(() => expect(state.resumeCalls).toBe(1));
    // recordedHotkeyToAccelerator rejects a bare key, so nothing was persisted.
    expect(state.shortcuts.moveWidgetUp).toBe(original);
  });

  it("disables every other row's Record button while one row is recording", async () => {
    const user = userEvent.setup();
    installFakeApi();
    renderWithProviders(<ShortcutsSection />);

    const recordButtons = screen.getAllByRole("button", { name: "Record" });
    await user.click(recordButtons[0]!);

    for (const button of screen.getAllByRole("button", { name: "Record" })) {
      expect(button).toBeDisabled();
    }
  });

  it("shows a warning next to a binding whose status reads unregistered", () => {
    installFakeApi({ shortcutStatus: { togglePanel: false } });
    renderWithProviders(<ShortcutsSection />, undefined, false, false, undefined, {
      moveWidgetUp: true,
      moveWidgetDown: true,
      moveWidgetLeft: true,
      moveWidgetRight: true,
      toggleClickThrough: true,
      captureScreenshot: true,
      previousAnswer: true,
      nextAnswer: true,
      scrollThreadUp: true,
      scrollThreadDown: true,
      togglePanel: false,
      showBaseApp: true,
      gatherWindows: true,
      askAboutTheCall: true,
    });

    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});
