import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AccountSnapshot, AccountState } from "@shared/types";
import { useAccount } from "@renderer/features/account/use-account";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CloudSignInPanel } from "./cloud-sign-in-panel";

const USER = { email: "diego@nw.pe", name: "Diego Pérez" };

function snapshot(state: AccountState, simulated = true): AccountSnapshot {
  return { state, simulated };
}

function signedIn(
  cloud: Partial<{
    status: "none" | "trial" | "trial-used" | "active";
    questionsLeft: number;
  }> = {},
): AccountState {
  return {
    status: "signed-in",
    user: USER,
    entitlements: {
      cloud: {
        status: cloud.status ?? "trial",
        questionsLeft: cloud.questionsLeft ?? 30,
        questionsIncluded: 30,
        renewsAt: null,
      },
      pro: false,
    },
  };
}

function renderPanel(
  state: AccountState | null,
  options: { simulated?: boolean; onUseLocal?: () => void; onUseOwnKey?: () => void } = {},
) {
  const fake = installFakeApi(
    state ? { account: snapshot(state, options.simulated ?? true) } : undefined,
  );
  renderWithProviders(
    <CloudSignInPanel
      snapshot={state ? snapshot(state, options.simulated ?? true) : null}
      onUseLocal={options.onUseLocal ?? vi.fn()}
      onUseOwnKey={options.onUseOwnKey ?? vi.fn()}
    />,
  );
  return fake;
}

describe("CloudSignInPanel", () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, "clipboard");
  });

  it("waits quietly while the first snapshot loads", () => {
    renderPanel(null);

    expect(screen.getByText("Checking…")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("signed out: offers sign-in on askyui.app and says what it costs", async () => {
    const user = userEvent.setup();
    const fake = renderPanel({ status: "signed-out", lastFailure: null });

    expect(screen.getByText("30 free questions · no card")).toBeVisible();
    expect(screen.getByText(/Google, GitHub or an email link\. No card/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Sign in on askyui.app" }));

    expect(fake.accountCalls).toEqual(["startSignIn"]);
  });

  it("tags the simulated adapter, and not a real one", () => {
    renderPanel({ status: "signed-out", lastFailure: null });
    expect(screen.getByTestId("cloud-simulated-tag")).toHaveTextContent("Simulated");
  });

  it("does not tag or offer demo buttons against a real server", () => {
    renderPanel(
      { status: "waiting-browser", expiresAt: Date.now() + 300_000 },
      { simulated: false },
    );

    expect(screen.queryByTestId("cloud-simulated-tag")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Demo: confirm" })).not.toBeInTheDocument();
  });

  it("waiting for the browser: counts down, offers a code or cancel", async () => {
    const user = userEvent.setup();
    const fake = renderPanel({ status: "waiting-browser", expiresAt: Date.now() + 125_000 });

    expect(screen.getByText("Waiting for your browser…")).toBeVisible();
    expect(screen.getByRole("timer")).toHaveTextContent("2:05");
    await user.click(screen.getByRole("button", { name: "Use a code instead" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(fake.accountCalls).toEqual(["useCode", "cancelSignIn"]);
  });

  it("device code: shows the code and its expiry, copies it, and goes back to the browser", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const fake = renderPanel({
      status: "device-code",
      code: "HKQ4-7T2M",
      verificationUrl: "askyui.app/device",
      expiresAt: Date.now() + 600_000,
    });

    expect(screen.getByTestId("cloud-device-code")).toHaveTextContent("HKQ4-7T2M");
    expect(screen.getByText("Go to askyui.app/device and enter this code")).toBeVisible();
    expect(screen.getByText("Expires in 10:00")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith("HKQ4-7T2M");
    expect(await screen.findByRole("button", { name: "Copied" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Back to browser sign-in" }));
    expect(fake.accountCalls).toEqual(["startSignIn"]);
  });

  it("code expired: offers a new code or cancel", async () => {
    const user = userEvent.setup();
    const fake = renderPanel({ status: "signed-out", lastFailure: "code-expired" });

    expect(screen.getByText("Code expired")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Get a new code" }));
    expect(fake.accountCalls).toEqual(["useCode"]);
  });

  it("no response: says nothing was saved and offers a retry or a code", async () => {
    const user = userEvent.setup();
    const fake = renderPanel({ status: "signed-out", lastFailure: "no-response" });

    expect(screen.getByText("We didn’t hear back from your browser.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await user.click(screen.getByRole("button", { name: "Use a code instead" }));
    expect(fake.accountCalls).toEqual(["startSignIn", "useCode"]);
  });

  it("offline: says Cloud needs a connection and can switch to Local", async () => {
    const user = userEvent.setup();
    const onUseLocal = vi.fn();
    const fake = renderPanel({ status: "signed-out", lastFailure: "offline" }, { onUseLocal });

    expect(screen.getByText("You’re offline.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Switch to Local" }));
    expect(onUseLocal).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(fake.accountCalls).toEqual(["startSignIn"]);
  });

  it("cancelled on the web: neutral tone, sign in again", () => {
    renderPanel({ status: "signed-out", lastFailure: "cancelled" });

    expect(screen.getByText("Sign-in was cancelled on the web. Nothing was saved.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Sign in on askyui.app" })).toBeVisible();
  });

  it("signed in: initials, email, the trial counter and the privacy line", () => {
    renderPanel(signedIn({ questionsLeft: 27 }));

    expect(screen.getByText("DP")).toBeVisible();
    expect(screen.getByText("diego@nw.pe")).toBeVisible();
    expect(screen.getByText("Cloud trial")).toBeVisible();
    expect(screen.getByText("27 of 30 questions left")).toBeVisible();
    expect(screen.getByText(/Yui picks the model per request\./)).toBeVisible();
    expect(screen.getByText(/Transcription stays on this Mac\./)).toBeVisible();
  });

  it("trial already used: three exits, each doing what it says", async () => {
    const user = userEvent.setup();
    const onUseLocal = vi.fn();
    const onUseOwnKey = vi.fn();
    const fake = renderPanel(signedIn({ status: "trial-used", questionsLeft: 0 }), {
      onUseLocal,
      onUseOwnKey,
    });

    expect(
      screen.getByText("This account already used its free trial. Pick how to continue."),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Continue with Cloud — $10/month" }));
    await user.click(screen.getByRole("button", { name: "Use Local" }));
    await user.click(screen.getByRole("button", { name: "Use my own key" }));

    expect(fake.accountCalls).toEqual(["openWeb:upgrade-cloud"]);
    expect(onUseLocal).toHaveBeenCalledTimes(1);
    expect(onUseOwnKey).toHaveBeenCalledTimes(1);
  });

  it("says so when a press cannot be sent", async () => {
    const user = userEvent.setup();
    renderPanel({ status: "signed-out", lastFailure: null });
    vi.spyOn(window.api.account, "startSignIn").mockRejectedValue(new Error("no handler"));

    await user.click(screen.getByRole("button", { name: "Sign in on askyui.app" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "That didn’t go through. Try again.",
    );
  });

  describe("driven by the account broadcast", () => {
    function Harness() {
      const account = useAccount();
      return <CloudSignInPanel snapshot={account} onUseLocal={vi.fn()} onUseOwnKey={vi.fn()} />;
    }

    it("goes from signed out through the browser wait and a device code to signed in", async () => {
      const user = userEvent.setup();
      const fake = installFakeApi();
      renderWithProviders(<Harness />);

      await user.click(await screen.findByRole("button", { name: "Sign in on askyui.app" }));
      expect(await screen.findByText("Waiting for your browser…")).toBeVisible();
      await user.click(screen.getByRole("button", { name: "Use a code instead" }));
      expect(await screen.findByTestId("cloud-device-code")).toHaveTextContent("HKQ4-7T2M");
      await user.click(screen.getByRole("button", { name: "Demo: confirm" }));

      expect(await screen.findByText("30 of 30 questions left")).toBeVisible();
      expect(fake.accountCalls).toEqual(["startSignIn", "useCode", "demo:authorize"]);
    });

    it("follows a broadcast made elsewhere, such as an offline failure", async () => {
      const fake = installFakeApi();
      renderWithProviders(<Harness />);
      await screen.findByRole("button", { name: "Sign in on askyui.app" });

      act(() =>
        fake.emitAccountChanged(snapshot({ status: "signed-out", lastFailure: "offline" })),
      );

      await waitFor(() => expect(screen.getByText("You’re offline.")).toBeVisible());
    });
  });
});
