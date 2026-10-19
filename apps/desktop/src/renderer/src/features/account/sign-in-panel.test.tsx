import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AccountSnapshot, AccountState } from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SignInPanel } from "./sign-in-panel";
import { useAccount } from "./use-account";

function snapshot(state: AccountState): AccountSnapshot {
  return { state, simulated: true };
}

function renderPanel(state: AccountState) {
  const fake = installFakeApi({ account: snapshot(state) });
  renderWithProviders(<SignInPanel snapshot={snapshot(state)} />);
  return fake;
}

describe("SignInPanel", () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, "clipboard");
  });

  it("idle: one primary way in, the methods, and the code link", async () => {
    const user = userEvent.setup();
    const fake = renderPanel({ status: "signed-out", lastFailure: null });

    expect(screen.getByRole("heading", { name: "Sign in on askyui.app" })).toBeVisible();
    expect(screen.getByText("Google, Apple or an email link. No password, no card.")).toBeVisible();
    expect(screen.getByText("or")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Continue in your browser" }));
    await user.click(screen.getByRole("button", { name: "Use a code instead" }));

    expect(fake.accountCalls).toEqual(["startSignIn", "useCode"]);
  });

  it("waiting for the browser: counts down, reopens the browser, offers a code or cancel", async () => {
    const user = userEvent.setup();
    const fake = renderPanel({ status: "waiting-browser", expiresAt: Date.now() + 125_000 });

    expect(screen.getByText("Waiting for your browser…")).toBeVisible();
    expect(
      screen.getByText(
        "Finish on askyui.app and press Authorize Yui. This window picks it up by itself.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("timer")).toHaveTextContent("2:05");
    await user.click(screen.getByRole("button", { name: "Open browser again" }));
    await user.click(screen.getByRole("button", { name: "Use a code instead" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(fake.accountCalls).toEqual(["startSignIn", "useCode", "cancelSignIn"]);
  });

  it("device code: shows the code and its expiry, copies it, and goes back to the browser", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const fake = renderPanel({
      status: "device-code",
      code: "HKQ4-7T2M",
      verificationUrl: "askyui.app/activate",
      expiresAt: Date.now() + 600_000,
    });

    expect(screen.getByText("Enter this code on the web")).toBeVisible();
    expect(screen.getByTestId("device-code")).toHaveTextContent("HKQ4-7T2M");
    expect(screen.getByText("Go to askyui.app/activate and enter this code")).toBeVisible();
    expect(screen.getByText("Expires in 10:00")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith("HKQ4-7T2M");
    expect(await screen.findByRole("button", { name: "Copied" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Back to browser sign-in" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(fake.accountCalls).toEqual(["startSignIn", "cancelSignIn"]);
  });

  it("offline: says it could not reach askyui.app, saved nothing, and offers a retry or a code", async () => {
    const user = userEvent.setup();
    const fake = renderPanel({ status: "signed-out", lastFailure: "offline" });

    expect(screen.getByText("Couldn’t reach askyui.app")).toBeVisible();
    expect(screen.getByText("Check your connection and retry. Nothing was saved.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await user.click(screen.getByRole("button", { name: "Use a code instead" }));

    expect(fake.accountCalls).toEqual(["startSignIn", "useCode"]);
  });

  it("no response: says nothing was saved and offers a retry or a code", async () => {
    const user = userEvent.setup();
    const fake = renderPanel({ status: "signed-out", lastFailure: "no-response" });

    expect(screen.getByText("We didn’t hear back from your browser.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await user.click(screen.getByRole("button", { name: "Use a code instead" }));

    expect(fake.accountCalls).toEqual(["startSignIn", "useCode"]);
  });

  it("code expired: offers a new code or cancel", async () => {
    const user = userEvent.setup();
    const fake = renderPanel({ status: "signed-out", lastFailure: "code-expired" });

    expect(screen.getByText("Code expired")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Get a new code" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(fake.accountCalls).toEqual(["useCode", "cancelSignIn"]);
  });

  it("cancelled on the web: the idle sign-in with a neutral note", () => {
    renderPanel({ status: "signed-out", lastFailure: "cancelled" });

    expect(screen.getByText("Sign-in was cancelled on the web. Nothing was saved.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Continue in your browser" })).toBeVisible();
  });

  it("says so when a press cannot be sent", async () => {
    const user = userEvent.setup();
    renderPanel({ status: "signed-out", lastFailure: null });
    vi.spyOn(window.api.account, "startSignIn").mockRejectedValue(new Error("no handler"));

    await user.click(screen.getByRole("button", { name: "Continue in your browser" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "That didn’t go through. Try again.",
    );
  });

  describe("driven by the account broadcast", () => {
    function Harness() {
      const account = useAccount();
      return account ? <SignInPanel snapshot={account} /> : null;
    }

    it("goes from idle through the browser wait to a device code", async () => {
      const user = userEvent.setup();
      const fake = installFakeApi();
      renderWithProviders(<Harness />);

      await user.click(await screen.findByRole("button", { name: "Continue in your browser" }));
      expect(await screen.findByText("Waiting for your browser…")).toBeVisible();
      await user.click(screen.getByRole("button", { name: "Use a code instead" }));
      expect(await screen.findByTestId("device-code")).toHaveTextContent("HKQ4-7T2M");
      expect(fake.accountCalls).toEqual(["startSignIn", "useCode"]);
    });

    it("follows a failure broadcast made elsewhere, such as going offline", async () => {
      const fake = installFakeApi();
      renderWithProviders(<Harness />);
      await screen.findByRole("button", { name: "Continue in your browser" });

      act(() =>
        fake.emitAccountChanged(snapshot({ status: "signed-out", lastFailure: "offline" })),
      );

      await waitFor(() => expect(screen.getByText("Couldn’t reach askyui.app")).toBeVisible());
    });
  });
});
