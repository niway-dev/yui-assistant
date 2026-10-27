import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AccountPlan, AccountSnapshot, AccountState } from "@shared/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { AccountSettings } from "./account-settings";

const SIGNED_OUT: AccountSnapshot = {
  state: { status: "signed-out", lastFailure: null },
  canKeepSignIn: true,
};

const CLOUD_TRIAL: AccountPlan = { kind: "cloud", status: "trial", trialEndsAt: null };

/** What the real adapter produces today: the real plan, and a Cloud trial nobody counts yet. */
function signedIn(plan: AccountPlan | null = CLOUD_TRIAL, canKeepSignIn = true): AccountSnapshot {
  return {
    canKeepSignIn,
    state: {
      status: "signed-in",
      user: { email: "user@example.com", name: "Alex Doe" },
      entitlements: { plan, cloud: { status: "untracked" } },
    },
  };
}

/** Counted statuses: nothing produces them until the gateway counts questions (ADR-0053); the UI is kept for then. */
function counted(
  status: "trial" | "trial-used" | "active",
  questionsLeft: number,
  plan: AccountPlan,
): AccountSnapshot {
  return {
    canKeepSignIn: true,
    state: {
      status: "signed-in",
      user: { email: "user@example.com", name: "Alex Doe" },
      entitlements: {
        plan,
        cloud: { status, questionsLeft, questionsIncluded: 30, renewsAt: null },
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
  ] as const satisfies ReadonlyArray<readonly [string, AccountState]>)(
    "draws nothing while %s: the welcome screen owns those states",
    async (_name, state) => {
      installFakeApi({ account: { canKeepSignIn: true, state } });
      renderWithProviders(<AccountSettings />);
      await act(async () => {});

      expect(screen.queryByTestId("account-settings")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Sign in/ })).not.toBeInTheDocument();
    },
  );

  it("signed in: shows who and the real plan, and says the Cloud trial is not tracked yet", async () => {
    installFakeApi({ account: signedIn() });
    renderWithProviders(<AccountSettings />);
    expect(await screen.findByText("Alex Doe")).toBeInTheDocument();
    expect(screen.getByText("user@example.com")).toBeInTheDocument();
    expect(screen.getByText("AD")).toBeInTheDocument();
    expect(screen.getByText("Cloud trial")).toBeInTheDocument();
    expect(screen.getByText("Cloud trial: not tracked yet")).toBeInTheDocument();
    // Nothing is invented: no counter, no bar.
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.queryByText(/questions left/)).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "Invoices, payment method, devices and account deletion live on askyui.app/account.",
      ),
    ).toBeInTheDocument();
  });

  it.each([
    [null, "No plan yet"],
    [{ kind: "license", status: "active", trialEndsAt: null }, "License"],
    [{ kind: "cloud", status: "active", trialEndsAt: null }, "Cloud"],
    [{ kind: "cloud", status: "canceled", trialEndsAt: null }, "Cloud · canceled"],
    [{ kind: "license", status: "canceled", trialEndsAt: null }, "License · canceled"],
  ] as const)("labels the plan %j as %s", async (plan, label) => {
    installFakeApi({ account: signedIn(plan as AccountPlan | null) });
    renderWithProviders(<AccountSettings />);
    expect(await screen.findByText(label)).toBeInTheDocument();
  });

  it("has no simulated badge and no demo outcomes", async () => {
    installFakeApi({ account: signedIn() });
    renderWithProviders(<AccountSettings />);
    await screen.findByTestId("account-settings");
    expect(screen.queryByText(/Simulated/)).not.toBeInTheDocument();
    expect(screen.queryByTestId("account-demo")).not.toBeInTheDocument();
    expect(screen.queryByText("Demo outcomes")).not.toBeInTheDocument();
  });

  it("signed in: the buttons open the plans and the billing page on askyui.app", async () => {
    const state = installFakeApi({ account: signedIn() });
    renderWithProviders(<AccountSettings />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "See plans on askyui.app" }));
    await user.click(screen.getByRole("button", { name: "Manage on askyui.app" }));
    expect(state.accountCalls).toEqual(["openWeb:upgrade-cloud", "openWeb:manage"]);
  });

  it("says so when this Mac cannot keep the sign-in", async () => {
    installFakeApi({ account: signedIn(CLOUD_TRIAL, false) });
    renderWithProviders(<AccountSettings />);
    expect(await screen.findByTestId("account-cannot-keep-sign-in")).toHaveTextContent(
      "Yui can’t keep you signed in on this Mac",
    );
  });

  it("stays quiet about it when the sign-in is kept", async () => {
    installFakeApi({ account: signedIn() });
    renderWithProviders(<AccountSettings />);
    await screen.findByTestId("account-settings");
    expect(screen.queryByTestId("account-cannot-keep-sign-in")).not.toBeInTheDocument();
  });

  describe("when questions are counted (ready for the gateway)", () => {
    it("shows the free questions left", async () => {
      installFakeApi({ account: counted("trial", 22, CLOUD_TRIAL) });
      renderWithProviders(<AccountSettings />);
      expect(await screen.findByText("22 of 30 free questions left")).toBeInTheDocument();
      expect(screen.getByRole("progressbar", { name: "Questions left" })).toHaveAttribute(
        "aria-valuenow",
        "22",
      );
      expect(screen.queryByText("Cloud trial: not tracked yet")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Continue with Cloud — $10/month" })).toBeNull();
    });

    it("trial used: offers Cloud", async () => {
      const state = installFakeApi({ account: counted("trial-used", 0, CLOUD_TRIAL) });
      renderWithProviders(<AccountSettings />);
      expect(await screen.findByText("All 30 free questions used")).toBeInTheDocument();
      await userEvent
        .setup()
        .click(screen.getByRole("button", { name: "Continue with Cloud — $10/month" }));
      expect(state.accountCalls).toEqual(["openWeb:upgrade-cloud"]);
    });
  });

  it("sign out asks first and only signs out on confirm", async () => {
    const state = installFakeApi({ account: signedIn() });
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
    const state = installFakeApi({ account: signedIn() });
    renderWithProviders(<AccountSettings />);
    expect(await screen.findByText("Cloud trial")).toBeInTheDocument();
    act(() =>
      state.emitAccountChanged(signedIn({ kind: "cloud", status: "active", trialEndsAt: null })),
    );
    expect(await screen.findByText("Cloud")).toBeInTheDocument();

    act(() => state.emitAccountChanged(SIGNED_OUT));
    await vi.waitFor(() =>
      expect(screen.queryByTestId("account-settings")).not.toBeInTheDocument(),
    );
  });
});
