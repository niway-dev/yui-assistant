import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type AccountSnapshot, type AppSettings } from "@shared/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FAKE_VALID_CODE, installFakeApi as installBaseFakeApi } from "@renderer/test/fake-api";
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

/**
 * The main window needs an account before anything else (ADR-0054), so tests
 * that are about what comes after sign-in start signed in; the account gate has
 * its own describe block below, which asks for the signed-out snapshot.
 */
function installFakeApi(initial: Parameters<typeof installBaseFakeApi>[0] = {}) {
  return installBaseFakeApi({ account: SIGNED_IN, ...initial });
}

/**
 * Signs in on the welcome screen the way a development build does: the browser
 * step, then the code pasted from the browser page.
 */
async function signInByPasting(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(screen.getByRole("button", { name: "Continue in your browser" }));
  await user.click(await screen.findByRole("button", { name: "Paste a code instead" }));
  await user.type(screen.getByLabelText("Code from the browser page"), `${FAKE_VALID_CODE}{Enter}`);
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
    // A replay offers Cancel, not Skip, and opens straight on the wizard: the person is signed in.
    expect(screen.queryByText("Skip for now")).not.toBeInTheDocument();
    expect(screen.queryByTestId("welcome-screen")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByTestId("setup-wizard")).not.toBeInTheDocument();
    expect(state.settings.hasCompletedOnboarding).toBe(true);
    expect(state.settings.setupVersion).toBe(1);
  });
});

/**
 * ADR-0054 section 1: every mode needs an account, so the main window opens on
 * the welcome screen until the account is signed in, for a first run and for
 * someone who finished setup earlier and then signed out. Widget, panel and
 * popover are never gated.
 */
describe("App account gate", () => {
  const MISSING_PARAKEET = [{ mode: "local-parakeet" as const, installed: false }];

  it("shows the welcome screen, not the wizard, on a first run without an account", async () => {
    installBaseFakeApi({ account: SIGNED_OUT });
    renderWithProviders(<App surface="main" />, settingsWith({ hasCompletedOnboarding: false }));

    expect(await screen.findByTestId("welcome-screen")).toBeInTheDocument();
    expect(screen.queryByTestId("setup-wizard")).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it("shows the welcome screen, not Home, for a completed setup that is signed out", async () => {
    installBaseFakeApi({ account: SIGNED_OUT });
    renderWithProviders(<App surface="main" />, settingsWith({ hasCompletedOnboarding: true }));

    expect(await screen.findByTestId("welcome-screen")).toBeInTheDocument();
    expect(screen.queryByTestId("setup-wizard")).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it("renders neither the welcome screen nor anything else while the account is still loading", async () => {
    let release: (snapshot: AccountSnapshot) => void = () => {};
    installBaseFakeApi({ account: SIGNED_IN });
    vi.spyOn(window.api.account, "get").mockReturnValue(
      new Promise<AccountSnapshot>((resolve) => {
        release = resolve;
      }),
    );
    renderWithProviders(<App surface="main" />, settingsWith({ hasCompletedOnboarding: true }));

    expect(screen.queryByTestId("welcome-screen")).not.toBeInTheDocument();
    expect(screen.queryByTestId("setup-wizard")).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();

    await act(async () => release(SIGNED_IN));
    expect(await screen.findByRole("navigation")).toBeInTheDocument();
    // A signed-in person never saw the sign-in screen in between.
    expect(screen.queryByTestId("welcome-screen")).not.toBeInTheDocument();
  });

  it("signed in and not onboarded goes to the wizard, starting on Access", async () => {
    installBaseFakeApi({ account: SIGNED_IN });
    renderWithProviders(<App surface="main" />, settingsWith({ hasCompletedOnboarding: false }));

    expect(await screen.findByTestId("setup-wizard")).toBeInTheDocument();
    expect(screen.queryByTestId("welcome-screen")).not.toBeInTheDocument();
    expect(screen.getByText("Stage 1 of 4")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Where should answers run?" })).toBeInTheDocument();
  });

  it("signed in and onboarded goes to Home", async () => {
    installBaseFakeApi({ account: SIGNED_IN });
    renderWithProviders(<App surface="main" />, settingsWith({ hasCompletedOnboarding: true }));

    expect(await screen.findByRole("navigation")).toBeInTheDocument();
    expect(screen.queryByTestId("welcome-screen")).not.toBeInTheDocument();
    expect(screen.queryByTestId("setup-wizard")).not.toBeInTheDocument();
  });

  it("signing in on the welcome screen opens the wizard for a first run", async () => {
    const user = userEvent.setup();
    const state = installBaseFakeApi({ account: SIGNED_OUT });
    renderWithProviders(<App surface="main" />, settingsWith({ hasCompletedOnboarding: false }));
    await screen.findByTestId("welcome-screen");

    await signInByPasting(user);

    expect(await screen.findByTestId("setup-wizard")).toBeInTheDocument();
    expect(screen.queryByTestId("welcome-screen")).not.toBeInTheDocument();
    expect(state.accountCalls).toEqual(["startSignIn", `useCode:${FAKE_VALID_CODE}`]);
    // The wizard keeps the setup layout the welcome screen asked for.
    expect(state.mainWindowModes.at(-1)).toBe("setup");
  });

  it("signing in on the welcome screen opens Home for someone who already finished setup, at the app size", async () => {
    const user = userEvent.setup();
    const state = installBaseFakeApi({ account: SIGNED_OUT });
    renderWithProviders(<App surface="main" />, settingsWith({ hasCompletedOnboarding: true }));
    await screen.findByTestId("welcome-screen");
    expect(state.mainWindowModes).toEqual(["setup"]);

    await signInByPasting(user);

    expect(await screen.findByRole("navigation")).toBeInTheDocument();
    expect(screen.queryByTestId("welcome-screen")).not.toBeInTheDocument();
    expect(state.mainWindowModes).toEqual(["setup", "app"]);
  });

  it("signing out from Settings lands on the welcome screen", async () => {
    const user = userEvent.setup();
    const state = installBaseFakeApi({ account: SIGNED_IN });
    renderWithProviders(<App surface="main" />, settingsWith({ hasCompletedOnboarding: true }));
    await user.click(await screen.findByText("Settings"));
    await user.click(screen.getByRole("button", { name: "Account" }));
    await user.click(await screen.findByRole("button", { name: "Sign out" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Sign out" }));

    expect(await screen.findByTestId("welcome-screen")).toBeInTheDocument();
    expect(state.accountCalls).toContain("signOut");
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it("starts no Parakeet download on the welcome screen, only once the person is in", async () => {
    const user = userEvent.setup();
    const state = installBaseFakeApi({
      account: SIGNED_OUT,
      transcriptionEngines: MISSING_PARAKEET,
    });
    renderWithProviders(<App surface="main" />, settingsWith({ hasCompletedOnboarding: false }));
    await screen.findByTestId("welcome-screen");
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(state.transcriptionModelDownloadCalls).toEqual([]);

    await signInByPasting(user);

    await waitFor(() => expect(state.transcriptionModelDownloadCalls).toHaveLength(1));
  });

  it.each(["widget", "panel", "popover"] as const)(
    "never gates the %s surface on the account",
    async (surface) => {
      installBaseFakeApi({ account: SIGNED_OUT });
      renderWithProviders(
        <App surface={surface} />,
        settingsWith({ hasCompletedOnboarding: false }),
      );
      await act(async () => {});

      expect(screen.queryByTestId("welcome-screen")).not.toBeInTheDocument();
      expect(screen.queryByTestId("setup-wizard")).not.toBeInTheDocument();
    },
  );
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
 * it can be filmed, a returning person's sign-in is not, and the wizard's
 * switch lets either be changed.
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

  it("leaves a returning sign-in hidden", async () => {
    const state = installFakeApi({ account: SIGNED_OUT });
    renderWithProviders(<App surface="main" />, settingsWith({ hasCompletedOnboarding: true }));

    await screen.findByRole("button", { name: "Continue in your browser" });
    expect(state.captureVisible).toBe(false);
  });
});
