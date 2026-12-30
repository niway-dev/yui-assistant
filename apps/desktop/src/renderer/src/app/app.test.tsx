import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type AccountSnapshot, type AppSettings } from "@shared/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeApi as installBaseFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { messages } from "@invisible-assistant/i18n";
import { App } from "./app";

const share = messages.en.shareVisibility;

// `<App>` mounts surfaces that read from main on mount (the sidebar's
// permission/version fetch, the widget surface's capture state). None of the
// assertions below depend on those reads, but letting one resolve after a test
// has already finished trips React's "update not wrapped in act()" warning —
// flushed here, once, for every test in this file, rather than repeating an
// unrelated `waitFor` in each one.
afterEach(async () => {
  await act(async () => {});
});

const SIGNED_OUT: AccountSnapshot = {
  canKeepSignIn: true,
  state: { status: "signed-out", lastFailure: null },
};

const SIGNED_IN: AccountSnapshot = {
  canKeepSignIn: true,
  state: {
    status: "signed-in",
    user: { email: "user@example.com", name: "Alex Doe" },
    entitlements: {
      plan: { kind: "cloud", status: "trial", trialEndsAt: null },
      cloud: { status: "untracked" },
    },
  },
};

/** Signed in by default; the account describe block below covers signed out. */
function installFakeApi(initial: Parameters<typeof installBaseFakeApi>[0] = {}) {
  return installBaseFakeApi({ account: SIGNED_IN, ...initial });
}

const SHORTCUTS: AppSettings["shortcuts"] = {
  togglePanel: "CommandOrControl+\\",
  askAboutTheCall: "CommandOrControl+Return",
  captureScreenshot: "CommandOrControl+Shift+Return",
};

function settingsWith(patch: Partial<AppSettings>): AppSettings {
  return {
    locale: "en",
    theme: "system",
    shortcuts: SHORTCUTS,
    audioMode: "both",
    captureDisplayId: null,
    hasCompletedOnboarding: true,
    setupVersion: 1,
    transcriptionMode: "local-parakeet",
    answers: {
      version: 1,
      tier: "BYOK",
      vendor: "GEMINI",
      modelId: "gemini-3.8-flash",
      localModelId: "qwen3.5-4b-instruct",
    },
    microphoneDeviceId: null,
    saveCallAudio: false,
    liveCaptions: false,
    speakerDiarizationEnabled: true,
    callAudioConsentAcknowledged: false,
    callAudioRetentionDays: 30,
    callAudioPromptSeen: true,
    callAudioFirstStartNoteSeen: true,
    ...patch,
  };
}

/**
 * docs/adr/0066-visible-in-screen-share-is-a-product-mode.md: the main
 * window's top-right share chip is always there and always says one of the two states.
 * `main.tsx` fetches the real status before the first paint specifically so
 * there is no frame where it says "hidden" while the window is visible — a
 * recording could start in that exact frame. `renderWithProviders`'s
 * `captureVisible` argument stands in for that fetch here.
 */
describe("App share chip", () => {
  beforeEach(() => {
    installFakeApi();
  });

  it("says hidden from screen share by default — present, not merely an absent warning", () => {
    const { container } = renderWithProviders(<App surface="main" />, undefined, false);

    const chip = screen.getByTestId("share-visibility");
    expect(chip).toHaveAttribute("data-share", "hidden");
    expect(chip).toHaveTextContent(share.hidden);
    expect(container.firstElementChild).toHaveAttribute("data-share", "hidden");
  });

  it("says visible from the very first render when the initial status says so", () => {
    const { container } = renderWithProviders(<App surface="main" />, undefined, true);

    const chip = screen.getByTestId("share-visibility");
    expect(chip).toHaveAttribute("data-share", "visible");
    expect(chip).toHaveTextContent(share.visible);
    // The window's violet edge hangs off the shell.
    expect(container.firstElementChild).toHaveAttribute("data-share", "visible");
  });

  it("follows a change made elsewhere, live, without a remount", async () => {
    renderWithProviders(<App surface="main" />, undefined, false);
    expect(screen.getByTestId("share-visibility")).toHaveAttribute("data-share", "hidden");

    // Simulates the change arriving from outside this window (the rail's
    // indicator, the panel's, Settings) — the broadcast path
    // `onCaptureVisibilityChanged` (capture-visibility-context.tsx) exists to catch.
    await act(() => window.api.overlay.setCaptureVisible(true));

    expect(screen.getByTestId("share-visibility")).toHaveAttribute("data-share", "visible");
  });

  it("is a status chip, not a control: the mode changes in Settings", () => {
    renderWithProviders(<App surface="main" />, undefined, false);

    const chip = screen.getByTestId("share-visibility");
    expect(chip.tagName).not.toBe("BUTTON");
    expect(screen.queryByTestId("share-visibility-toggle")).not.toBeInTheDocument();
  });

  /** ADR-0066: the main window's tints follow the same rule main applies the OS material by. */
  it("switches the page to the translucent glass tints while hidden, and back to solid while visible", async () => {
    renderWithProviders(<App surface="main" />, undefined, false);
    expect(screen.getByTestId("main-shell")).toHaveAttribute("data-material", "glass");

    await act(() => window.api.overlay.setCaptureVisible(true));
    expect(screen.getByTestId("main-shell")).toHaveAttribute("data-material", "solid");

    await act(() => window.api.overlay.setCaptureVisible(false));
    expect(screen.getByTestId("main-shell")).toHaveAttribute("data-material", "glass");
  });

  it("stays solid where the system cannot hide the app", () => {
    installFakeApi({ canHideFromCapture: false });
    renderWithProviders(<App surface="main" />, undefined, { visible: true, canHide: false });
    expect(screen.getByTestId("main-shell")).toHaveAttribute("data-material", "solid");
  });

  it("never says the old alarm copy", () => {
    renderWithProviders(<App surface="main" />, undefined, true);

    expect(screen.queryByText(/not protected/i)).not.toBeInTheDocument();
  });
});

/**
 * docs/execution-plan.md Phase 3: the click-through banner is a separate,
 * visually distinct indicator from the share chip above — same
 * "fetched before first paint, broadcast live" shape, deliberately different
 * copy/colour (see app.module.css) so a screenshot can never confuse the two.
 * Mirrors the capture-visibility describe block's exact three-case shape.
 */
describe("App click-through banner", () => {
  beforeEach(() => {
    installFakeApi();
  });

  it("is absent when click-through is off (the default)", () => {
    renderWithProviders(<App surface="main" />, undefined, false, false);

    expect(screen.queryByText(/click-through/i)).not.toBeInTheDocument();
  });

  it("is present from the very first render when the initial state says click-through is on", () => {
    renderWithProviders(<App surface="main" />, undefined, false, true);

    expect(screen.getByText(/click-through/i)).toBeInTheDocument();
  });

  it("appears live when click-through changes after mount, without a remount", async () => {
    installFakeApi();
    renderWithProviders(<App surface="main" />, undefined, false, false);
    expect(screen.queryByText(/click-through/i)).not.toBeInTheDocument();

    // Simulates a change made from outside this window — including the
    // toggleClickThrough global shortcut handler, which broadcasts through
    // the exact same overlay:click-through-changed channel.
    await act(() => window.api.overlay.setClickThrough(true));

    expect(screen.getByText(/click-through/i)).toBeInTheDocument();
  });

  it("never renders the same text as the share chip, even when both are active", () => {
    renderWithProviders(<App surface="main" />, undefined, true, true);

    const banners = screen.getAllByRole("status");
    expect(banners).toHaveLength(2);
    expect(banners[0]?.textContent).not.toBe(banners[1]?.textContent);
  });
});

/**
 * docs/execution-plan.md Phase 4: no dialog appears at session start (there
 * is no session start yet), but onboarding *does* appear automatically on a
 * genuinely fresh install, and never again afterwards unless replayed from
 * Settings — see the Phase 4 entry: https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-4--permissions-capture-and-honest-status
 */
describe("App onboarding gating", () => {
  beforeEach(() => {
    installFakeApi();
  });

  it("shows onboarding automatically when hasCompletedOnboarding is false", async () => {
    renderWithProviders(<App surface="main" />, settingsWith({ hasCompletedOnboarding: false }));

    expect(await screen.findByTestId("setup-wizard")).toBeInTheDocument();
  });

  it("first-run setup renders full-window, not inside a dialog, and Home is not rendered behind it", async () => {
    renderWithProviders(<App surface="main" />, settingsWith({ hasCompletedOnboarding: false }));

    const wizard = await screen.findByTestId("setup-wizard");
    expect(wizard.tagName).toBe("MAIN");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(wizard).not.toHaveAttribute("aria-modal");
    // Home's sidebar is not in the document at all (hidden would still be a DOM node).
    expect(screen.queryByText("Settings")).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: /Main|Sidebar/i })).not.toBeInTheDocument();
  });

  it("Escape does not close the first-run setup, because it is not a dialog", async () => {
    const user = userEvent.setup();
    renderWithProviders(<App surface="main" />, settingsWith({ hasCompletedOnboarding: false }));
    await screen.findByTestId("setup-wizard");

    await user.keyboard("{Escape}");

    expect(screen.getByTestId("setup-wizard")).toBeInTheDocument();
  });

  it("a replayed setup hides Home but keeps it mounted, so Cancel returns to the same page", async () => {
    const user = userEvent.setup();
    installFakeApi();
    renderWithProviders(<App surface="main" />, settingsWith({ hasCompletedOnboarding: true }));
    await user.click(await screen.findByText("Settings"));
    await user.click(screen.getByRole("button", { name: "Run setup again" }));

    // Hidden from the accessibility tree and the screen...
    expect(screen.queryByRole("button", { name: "Run setup again" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    // ...and back on Settings, not reset to Home.
    expect(screen.getByRole("button", { name: "Run setup again" })).toBeInTheDocument();
  });

  it("never shows onboarding automatically once it has been completed", async () => {
    renderWithProviders(<App surface="main" />, settingsWith({ hasCompletedOnboarding: true }));

    expect(await screen.findByRole("navigation")).toBeInTheDocument();
    expect(screen.queryByTestId("setup-wizard")).not.toBeInTheDocument();
  });

  it("skipping the first-run setup stops it reopening, but does not mark the setup as saved", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ settings: { hasCompletedOnboarding: false, setupVersion: 0 } });
    renderWithProviders(
      <App surface="main" />,
      settingsWith({ hasCompletedOnboarding: false, setupVersion: 0 }),
    );

    await user.click(await screen.findByText("Set up later"));

    await waitFor(() => expect(screen.queryByTestId("setup-wizard")).not.toBeInTheDocument());
    expect(state.settings.hasCompletedOnboarding).toBe(true);
    expect(state.settings.setupVersion).toBe(0);
  });

  it("re-entering setup from Settings shows it again without writing anything, and Cancel closes it", async () => {
    const user = userEvent.setup();
    const state = installFakeApi();
    renderWithProviders(<App surface="main" />, settingsWith({ hasCompletedOnboarding: true }));

    await user.click(await screen.findByText("Settings"));
    await user.click(screen.getByRole("button", { name: "Run setup again" }));

    expect(screen.getByTestId("setup-wizard")).toBeInTheDocument();
    // A replay offers Cancel, not Skip.
    expect(screen.queryByText("Skip for now")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByTestId("setup-wizard")).not.toBeInTheDocument();
    expect(state.settings.hasCompletedOnboarding).toBe(true);
    expect(state.settings.setupVersion).toBe(1);
  });
});

/**
 * ADR-0093: the account is optional. It never decides what the main window
 * shows, and signing in lives in Settings › Account.
 */
describe("App without an account", () => {
  it("a first run opens the wizard and starts the transcription download", async () => {
    const state = installBaseFakeApi({
      account: SIGNED_OUT,
      transcriptionEngines: [{ mode: "local-parakeet", installed: false }],
    });
    renderWithProviders(<App surface="main" />, settingsWith({ hasCompletedOnboarding: false }));

    expect(await screen.findByTestId("setup-wizard")).toBeInTheDocument();
    expect(screen.getByText("Stage 1 of 4")).toBeInTheDocument();
    expect(screen.queryByTestId("sign-in-panel")).not.toBeInTheDocument();
    await waitFor(() => expect(state.transcriptionModelDownloadCalls).toHaveLength(1));
  });

  it("a completed setup opens Home, hidden from screen share", async () => {
    const state = installBaseFakeApi({ account: SIGNED_OUT });
    renderWithProviders(<App surface="main" />, settingsWith({ hasCompletedOnboarding: true }));

    expect(await screen.findByRole("navigation")).toBeInTheDocument();
    expect(screen.queryByTestId("setup-wizard")).not.toBeInTheDocument();
    expect(screen.queryByTestId("sign-in-panel")).not.toBeInTheDocument();
    expect(state.captureVisible).toBe(false);
  });

  it("does not wait for the account: Home opens while the first read is pending", async () => {
    installBaseFakeApi({ account: SIGNED_OUT });
    vi.spyOn(window.api.account, "get").mockReturnValue(new Promise<AccountSnapshot>(() => {}));
    renderWithProviders(<App surface="main" />, settingsWith({ hasCompletedOnboarding: true }));

    expect(await screen.findByRole("navigation")).toBeInTheDocument();
  });

  it("signing out from Settings stays in Settings and offers the sign-in again", async () => {
    const user = userEvent.setup();
    const state = installBaseFakeApi({ account: SIGNED_IN });
    renderWithProviders(<App surface="main" />, settingsWith({ hasCompletedOnboarding: true }));
    await user.click(await screen.findByText("Settings"));
    await user.click(screen.getByRole("button", { name: "Account" }));
    await user.click(await screen.findByRole("button", { name: "Sign out" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Sign out" }));

    expect(await screen.findByRole("button", { name: "Continue in your browser" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Account" })).toBeInTheDocument();
    expect(state.accountCalls).toContain("signOut");
  });
});

/**
 * One renderer bundle, three surfaces (spec "One renderer bundle"): each
 * window reads `?surface=` from its own URL and `main.tsx` passes the result
 * here. The widget floats over the call and the panel is its own window
 * beside it — neither has tabs, onboarding or anything to navigate to.
 */
describe("App surface", () => {
  beforeEach(() => {
    installFakeApi();
  });

  it("renders the widget surface, and no navigation, on the widget surface", async () => {
    renderWithProviders(<App surface="widget" />);

    expect(await screen.findByTestId("widget-surface")).toBeInTheDocument();
    expect(screen.queryByTestId("panel-surface")).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it("renders the panel surface, and no widget, on the panel surface", async () => {
    renderWithProviders(<App surface="panel" />);

    expect(await screen.findByTestId("panel-surface")).toBeInTheDocument();
    expect(screen.queryByTestId("widget")).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it("renders the base app's navigation, and neither session surface, on the main surface", async () => {
    renderWithProviders(<App surface="main" />);

    expect(await screen.findByRole("navigation")).toBeInTheDocument();
    expect(screen.queryByTestId("widget-surface")).not.toBeInTheDocument();
    expect(screen.queryByTestId("panel-surface")).not.toBeInTheDocument();
  });
});

/**
 * ADR-0066 amendment 2026-11-05: a first run is visible to screen capture so
 * it can be filmed, and the wizard's switch hides it again.
 */
describe("First-run share mode", () => {
  const toggleName = messages.en.onboarding.shareToggleTitle;

  it("lifts hiding for a first run, and the wizard switch hides it again", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ settings: { hasCompletedOnboarding: false, setupVersion: 0 } });
    renderWithProviders(<App surface="main" />, settingsWith({ hasCompletedOnboarding: false }));

    await waitFor(() => expect(state.captureVisible).toBe(true));
    const toggle = await screen.findByRole("switch", { name: toggleName });
    expect(toggle).toBeChecked();

    await user.click(toggle);
    await waitFor(() => expect(state.captureVisible).toBe(false));
  });
});
