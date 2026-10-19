import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AccountSnapshot } from "@shared/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { AccountSettings } from "./account-settings";

const SIGNED_OUT: AccountSnapshot = {
  state: { status: "signed-out", lastFailure: null },
  simulated: true,
};

function signedIn(
  questionsLeft: number,
  status: "trial" | "trial-used" = "trial",
): AccountSnapshot {
  return {
    simulated: true,
    state: {
      status: "signed-in",
      user: { email: "diego@nw.pe", name: "Diego Paz" },
      entitlements: {
        cloud: { status, questionsLeft, questionsIncluded: 30, renewsAt: null },
        pro: false,
      },
    },
  };
}

describe("AccountSettings", () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ["signed out", SIGNED_OUT.state],
    ["waiting for the browser", { status: "waiting-browser", expiresAt: Date.now() + 180_000 }],
    [
      "showing a device code",
      {
        status: "device-code",
        code: "WDJB-MJHT",
        verificationUrl: "askyui.app/activate",
        expiresAt: Date.now() + 600_000,
      },
    ],
  ] as const)(
    "draws nothing while %s: the welcome screen owns those states",
    async (_name, state) => {
      installFakeApi({ account: { simulated: true, state } });
      renderWithProviders(<AccountSettings />);
      await act(async () => {});

      expect(screen.queryByTestId("account-settings")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Sign in/ })).not.toBeInTheDocument();
    },
  );

  it("signed in: shows who, the plan and the free questions left", async () => {
    installFakeApi({ account: signedIn(22) });
    renderWithProviders(<AccountSettings />);
    expect(await screen.findByText("Diego Paz")).toBeInTheDocument();
    expect(screen.getByText("diego@nw.pe")).toBeInTheDocument();
    expect(screen.getByText("DP")).toBeInTheDocument();
    expect(screen.getByText("Cloud trial")).toBeInTheDocument();
    expect(screen.getByText("22 of 30 free questions left")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Questions left" })).toHaveAttribute(
      "aria-valuenow",
      "22",
    );
    expect(
      screen.getByText("Invoices, card and cancellation live on askyui.app."),
    ).toBeInTheDocument();
  });

  it("signed in: the buttons open the matching askyui.app page", async () => {
    const state = installFakeApi({ account: signedIn(22) });
    renderWithProviders(<AccountSettings />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Get 200 more · $5" }));
    await user.click(screen.getByRole("button", { name: "Manage on askyui.app" }));
    expect(state.accountCalls).toEqual(["openWeb:top-up", "openWeb:manage"]);
  });

  it("trial used: offers Cloud instead of a pack", async () => {
    const state = installFakeApi({ account: signedIn(0, "trial-used") });
    renderWithProviders(<AccountSettings />);
    expect(await screen.findByText("Cloud trial used")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Get 200 more · $5" })).not.toBeInTheDocument();
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Continue with Cloud — $10/month" }));
    expect(state.accountCalls).toEqual(["openWeb:upgrade-cloud"]);
  });

  it("sign out asks first and only signs out on confirm", async () => {
    const state = installFakeApi({ account: signedIn(22) });
    renderWithProviders(<AccountSettings />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(screen.getByText("Sign out of Yui on this Mac?")).toBeInTheDocument();
    expect(state.accountCalls).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(state.accountCalls).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Sign out" }));
    const dialog = screen.getByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Sign out" }));
    expect(state.accountCalls).toEqual(["signOut"]);
  });

  it("follows account:changed, and leaves the page when the account signs out", async () => {
    const state = installFakeApi({ account: signedIn(22) });
    renderWithProviders(<AccountSettings />);
    expect(await screen.findByText("22 of 30 free questions left")).toBeInTheDocument();
    act(() => state.emitAccountChanged(signedIn(5)));
    expect(await screen.findByText("5 of 30 free questions left")).toBeInTheDocument();

    act(() => state.emitAccountChanged(SIGNED_OUT));
    await vi.waitFor(() =>
      expect(screen.queryByTestId("account-settings")).not.toBeInTheDocument(),
    );
  });

  it("shows the demo row only while simulated", async () => {
    const state = installFakeApi({ account: signedIn(22) });
    renderWithProviders(<AccountSettings />);
    const user = userEvent.setup();
    expect(await screen.findByText(/Simulated — no account/)).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Ask one question" }));
    expect(state.accountCalls).toEqual(["demo:use-one-question"]);

    act(() => state.emitAccountChanged({ ...signedIn(22), simulated: false }));
    await vi.waitFor(() => expect(screen.queryByTestId("account-demo")).not.toBeInTheDocument());
    expect(screen.queryByText(/Simulated — no account/)).not.toBeInTheDocument();
  });
});
