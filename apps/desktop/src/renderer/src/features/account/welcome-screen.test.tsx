import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AccountSnapshot, AccountState } from "@shared/types";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { WelcomeScreen } from "./welcome-screen";

function snapshot(state: AccountState, simulated = true): AccountSnapshot {
  return { state, simulated };
}

const IDLE: AccountState = { status: "signed-out", lastFailure: null };

function renderWelcome(state: AccountState = IDLE, simulated = true) {
  const fake = installFakeApi({ account: snapshot(state, simulated) });
  renderWithProviders(<WelcomeScreen snapshot={snapshot(state, simulated)} />);
  return fake;
}

describe("WelcomeScreen", () => {
  it("introduces Yui, the one account for the plan, and what never leaves the Mac", () => {
    renderWelcome();

    const screenEl = screen.getByTestId("welcome-screen");
    expect(within(screenEl).getByRole("heading", { level: 1, name: "Hi, I’m Yui." })).toBeVisible();
    expect(
      within(screenEl).getByText(
        "One account for your plan: the free trial, and Cloud if you keep it. Nothing to paste, ever.",
      ),
    ).toBeVisible();
    expect(screenEl).toHaveTextContent("Your account is only for your plan.");
    expect(screenEl).toHaveTextContent(
      "In Local and Own key modes, your calls, transcripts and screenshots never reach Yui’s servers. API keys stay in your Mac’s Keychain.",
    );
    expect(
      within(screenEl).getByText(
        "Transcription always runs on this Mac. It starts downloading as soon as you’re in.",
      ),
    ).toBeVisible();
    // The design's Pro clause is deferred (ADR-0053).
    expect(screenEl).not.toHaveTextContent(/Pro if you buy it/);
  });

  it("asks for the setup window size, and does not hand the size back on its own", () => {
    const fake = renderWelcome();

    expect(fake.mainWindowModes).toEqual(["setup"]);
  });

  it("starts no download: the transcription model waits until the person is in", async () => {
    const fake = installFakeApi({
      account: snapshot(IDLE),
      transcriptionEngines: [{ mode: "local-parakeet", installed: false }],
    });
    renderWithProviders(<WelcomeScreen snapshot={snapshot(IDLE)} />);
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(fake.transcriptionModelDownloadCalls).toEqual([]);
    expect(fake.accountCalls).toEqual([]);
  });

  it("idle: Continue in your browser starts the sign-in", async () => {
    const user = userEvent.setup();
    const fake = renderWelcome();

    expect(screen.getByRole("heading", { name: "Sign in on askyui.app" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Continue in your browser" }));

    expect(fake.accountCalls).toEqual(["startSignIn"]);
  });

  it("waiting: shows the wait and its three exits", () => {
    renderWelcome({ status: "waiting-browser", expiresAt: Date.now() + 180_000 });

    expect(screen.getByText("Waiting for your browser…")).toBeVisible();
    expect(screen.getByRole("button", { name: "Open browser again" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Use a code instead" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeVisible();
  });

  it("device code: shows the code and the way back", () => {
    renderWelcome({
      status: "device-code",
      code: "WDJB-MJHT",
      verificationUrl: "askyui.app/activate",
      expiresAt: Date.now() + 600_000,
    });

    expect(screen.getByTestId("device-code")).toHaveTextContent("WDJB-MJHT");
    expect(screen.getByRole("button", { name: "Back to browser sign-in" })).toBeVisible();
  });

  it("failed (offline): says it could not reach askyui.app", () => {
    renderWelcome({ status: "signed-out", lastFailure: "offline" });

    expect(screen.getByText("Couldn’t reach askyui.app")).toBeVisible();
    expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Use a code instead" })).toBeVisible();
  });

  describe("while the account is simulated", () => {
    it("says so and keeps the demo outcomes reachable, so nobody is stuck here", async () => {
      const user = userEvent.setup();
      const fake = renderWelcome();

      expect(screen.getByTestId("welcome-simulated-tag")).toHaveTextContent(
        "Simulated — no account is contacted yet",
      );
      const demo = screen.getByTestId("account-demo");
      expect(within(demo).getByText("Demo outcomes")).toBeVisible();
      await user.click(within(demo).getByRole("button", { name: "Authorize" }));
      await user.click(within(demo).getByRole("button", { name: "Offline" }));

      expect(fake.accountCalls).toEqual(["demo:authorize", "demo:offline"]);
    });

    it("offers only the sign-in outcomes, not the ones that need a signed-in account", () => {
      renderWelcome();

      const demo = screen.getByTestId("account-demo");
      for (const name of ["Authorize", "Authorize (trial used)", "Cancel on web", "No response"]) {
        expect(within(demo).getByRole("button", { name })).toBeVisible();
      }
      expect(within(demo).queryByRole("button", { name: "Ask one question" })).toBeNull();
      expect(within(demo).queryByRole("button", { name: "Use up the trial" })).toBeNull();
    });
  });

  it("against a real server it shows neither the badge nor the demo outcomes", () => {
    renderWelcome(IDLE, false);

    expect(screen.queryByTestId("welcome-simulated-tag")).not.toBeInTheDocument();
    expect(screen.queryByTestId("account-demo")).not.toBeInTheDocument();
  });
});
