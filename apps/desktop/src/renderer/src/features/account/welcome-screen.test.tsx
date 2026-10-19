import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AccountSnapshot, AccountState } from "@shared/types";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { WelcomeScreen } from "./welcome-screen";

function snapshot(state: AccountState, canKeepSignIn = true): AccountSnapshot {
  return { state, canKeepSignIn };
}

const IDLE: AccountState = { status: "signed-out", lastFailure: null };

function renderWelcome(state: AccountState = IDLE, canKeepSignIn = true) {
  const fake = installFakeApi({ account: snapshot(state, canKeepSignIn) });
  renderWithProviders(<WelcomeScreen snapshot={snapshot(state, canKeepSignIn)} />);
  return fake;
}

describe("WelcomeScreen", () => {
  it("introduces Yui, the one account for the plan, and what never leaves the Mac", () => {
    renderWelcome();

    const screenEl = screen.getByTestId("welcome-screen");
    expect(within(screenEl).getByRole("heading", { level: 1, name: "Hi, I’m Yui." })).toBeVisible();
    expect(
      within(screenEl).getByText(
        "One account for your plan: the free trial, and Cloud if you keep it. You sign in on askyui.app, in your browser.",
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

  it("idle: Continue in your browser starts the sign-in, and there is no code link yet", async () => {
    const user = userEvent.setup();
    const fake = renderWelcome();

    expect(screen.getByRole("heading", { name: "Sign in on askyui.app" })).toBeVisible();
    expect(screen.getByText("Google, Apple or an email link. No password, no card.")).toBeVisible();
    // A paste needs the browser step first, so idle offers nothing to paste.
    expect(screen.queryByRole("button", { name: /code/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Continue in your browser" }));

    expect(fake.accountCalls).toEqual(["startSignIn"]);
  });

  it("waiting: shows the wait, reopening the browser, pasting a code and cancel", () => {
    renderWelcome({ status: "waiting-browser", expiresAt: Date.now() + 180_000 });

    expect(screen.getByText("Waiting for your browser…")).toBeVisible();
    expect(screen.getByRole("button", { name: "Open browser again" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Paste a code instead" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeVisible();
  });

  it("failed (offline): says it could not reach askyui.app", () => {
    renderWelcome({ status: "signed-out", lastFailure: "offline" });

    expect(screen.getByText("Couldn’t reach askyui.app")).toBeVisible();
    expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
  });

  it("failed (invalid code): says the code did not work and how to start again", () => {
    renderWelcome({ status: "signed-out", lastFailure: "invalid-code" });

    expect(screen.getByText("That code didn’t work.")).toBeVisible();
    expect(
      screen.getByText(
        "It may have expired or been used already. Start again — each code works once.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
  });

  it("is a real sign-in: no simulated badge and no demo outcomes", () => {
    renderWelcome();

    expect(screen.queryByTestId("welcome-simulated-tag")).not.toBeInTheDocument();
    expect(screen.queryByTestId("account-demo")).not.toBeInTheDocument();
    expect(screen.queryByText(/Simulated/)).not.toBeInTheDocument();
  });

  it("says up front when this Mac cannot keep the sign-in", () => {
    renderWelcome(IDLE, false);

    expect(screen.getByTestId("welcome-cannot-keep-sign-in")).toHaveTextContent(
      "Yui can’t keep you signed in on this Mac",
    );
  });

  it("stays quiet about it when the sign-in can be kept", () => {
    renderWelcome();

    expect(screen.queryByTestId("welcome-cannot-keep-sign-in")).not.toBeInTheDocument();
  });
});
