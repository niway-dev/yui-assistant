import { describe, expect, it, vi } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { DEFAULT_SETTINGS, renderWithProviders } from "@renderer/test/render";
import { SetupWizard } from "./setup-wizard";

const FRESH = { ...DEFAULT_SETTINGS, hasCompletedOnboarding: false, setupVersion: 0 };

describe("main window mode", () => {
  it("asks for the setup layout on mount and the app layout on unmount", () => {
    const state = installFakeApi({
      settings: { hasCompletedOnboarding: false, setupVersion: 0 },
      transcriptionEngines: [{ mode: "local-parakeet", installed: true }],
    });
    const view = renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
    expect(state.mainWindowModes).toEqual(["setup"]);
    view.unmount();
    expect(state.mainWindowModes).toEqual(["setup", "app"]);
  });
});
