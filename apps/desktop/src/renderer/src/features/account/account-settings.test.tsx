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

  it("signed out: explains when an account is needed and starts sign-in on click", async () => {
    const state = installFakeApi({ account: SIGNED_OUT });
    renderWithProviders(<AccountSettings />);
    expect(await screen.findByText(/An account is only needed for Cloud/)).toBeInTheDocument();
    expect(screen.getByText(/Simulated — no account is contacted yet/)).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole("button", { name: "Sign in on askyui.app" }));
    expect(state.accountCalls).toEqual(["startSignIn"]);
  });

  it("shows the waiting state with cancel and the code fallback", async () => {
    const state = installFakeApi({
      account: {
        simulated: true,
        state: { status: "waiting-browser", expiresAt: Date.now() + 180_000 },
      },
    });
    renderWithProviders(<AccountSettings />);
    expect(await screen.findByText("Waiting for your browser…")).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Use a code instead" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(state.accountCalls).toEqual(["useCode", "cancelSignIn"]);
  });

  it("shows the device code with its countdown and a copy button", async () => {
    installFakeApi({
      account: {
        simulated: true,
        state: {
          status: "device-code",
          code: "WDJB-MJHT",
          verificationUrl: "askyui.app/activate",
          expiresAt: Date.now() + 600_000,
        },
      },
    });
    renderWithProviders(<AccountSettings />);
    expect(await screen.findByTestId("device-code")).toHaveTextContent("WDJB-MJHT");
    expect(screen.getByText("Go to askyui.app/activate")).toBeInTheDocument();
    expect(screen.getByText(/Expires in 10:00|Expires in 9:5\d/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy code" })).toBeInTheDocument();
  });

  it.each([
    ["no-response", "We didn’t hear back from your browser.", "Try again"],
    ["code-expired", "Code expired", "Get a new code"],
    ["cancelled", "Sign-in was cancelled on the web. Nothing was saved.", "Sign in on askyui.app"],
    ["offline", "You’re offline.", "Try again"],
  ] as const)("signed out after %s explains it", async (lastFailure, text, action) => {
    installFakeApi({
      account: { simulated: true, state: { status: "signed-out", lastFailure } },
    });
    renderWithProviders(<AccountSettings />);
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: action })).toBeInTheDocument();
  });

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

  it("follows account:changed", async () => {
    const state = installFakeApi({ account: SIGNED_OUT });
    renderWithProviders(<AccountSettings />);
    await screen.findByRole("button", { name: "Sign in on askyui.app" });
    act(() => state.emitAccountChanged(signedIn(5)));
    expect(await screen.findByText("5 of 30 free questions left")).toBeInTheDocument();
  });

  it("shows the demo row only while simulated", async () => {
    const state = installFakeApi({ account: SIGNED_OUT });
    renderWithProviders(<AccountSettings />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Authorize" }));
    expect(state.accountCalls).toEqual(["demo:authorize"]);

    act(() => state.emitAccountChanged({ ...SIGNED_OUT, simulated: false }));
    await vi.waitFor(() => expect(screen.queryByTestId("account-demo")).not.toBeInTheDocument());
    expect(screen.queryByText(/Simulated — no account/)).not.toBeInTheDocument();
  });
});
