import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AccountSnapshot, AccountState } from "@shared/types";
import { useAccount } from "@renderer/features/account/use-account";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { describe, expect, it, vi } from "vitest";
import { CloudAccountStatus } from "./cloud-account-status";

const USER = { email: "diego@nw.pe", name: "Diego Pérez" };

function snapshot(state: AccountState): AccountSnapshot {
  return { state, canKeepSignIn: true };
}

const PLAN = { kind: "cloud", status: "trial", trialEndsAt: null } as const;

/** The real account: the Cloud trial is not counted by any server yet (ADR-0053). */
function signedInUntracked(): AccountState {
  return {
    status: "signed-in",
    user: USER,
    entitlements: { plan: PLAN, cloud: { status: "untracked" } },
  };
}

/** A counted account, which nothing produces until the gateway counts questions. */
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
      plan: PLAN,
      cloud: {
        status: cloud.status ?? "trial",
        questionsLeft: cloud.questionsLeft ?? 30,
        questionsIncluded: 30,
        renewsAt: null,
      },
    },
  };
}

function renderStatus(
  state: AccountState | null,
  options: { onUseLocal?: () => void; onUseOwnKey?: () => void } = {},
) {
  const fake = installFakeApi(state ? { account: snapshot(state) } : undefined);
  renderWithProviders(
    <CloudAccountStatus
      snapshot={state ? snapshot(state) : null}
      onUseLocal={options.onUseLocal ?? vi.fn()}
      onUseOwnKey={options.onUseOwnKey ?? vi.fn()}
    />,
  );
  return fake;
}

describe("CloudAccountStatus", () => {
  it("waits quietly while the first snapshot loads", () => {
    renderStatus(null);

    expect(screen.getByText("Checking…")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("never offers a sign-in: signing in happens on the welcome screen", () => {
    renderStatus({ status: "signed-out", lastFailure: null });

    expect(screen.queryByRole("button", { name: /Sign in/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("signed in (the real account): email, 'not tracked yet' and the privacy line, no number", () => {
    renderStatus(signedInUntracked());

    expect(screen.getByText("DP")).toBeVisible();
    expect(screen.getByText("diego@nw.pe")).toBeVisible();
    expect(screen.getByTestId("cloud-trial-untracked")).toHaveTextContent(
      "Cloud trial: not tracked yet",
    );
    expect(screen.queryByText(/questions left/)).not.toBeInTheDocument();
    expect(screen.getByText(/Yui picks the model per request\./)).toBeVisible();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("signed in with counted questions: the trial counter and the privacy line", () => {
    renderStatus(signedIn({ questionsLeft: 27 }));

    expect(screen.getByText("DP")).toBeVisible();
    expect(screen.getByText("diego@nw.pe")).toBeVisible();
    expect(screen.getByText("Cloud trial")).toBeVisible();
    expect(screen.getByText("27 of 30 questions left")).toBeVisible();
    expect(screen.getByText(/Yui picks the model per request\./)).toBeVisible();
    expect(screen.getByText(/Transcription stays on this Mac\./)).toBeVisible();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("trial already used: three exits, each doing what it says", async () => {
    const user = userEvent.setup();
    const onUseLocal = vi.fn();
    const onUseOwnKey = vi.fn();
    const fake = renderStatus(signedIn({ status: "trial-used", questionsLeft: 0 }), {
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

  it("follows the account broadcast, such as the trial running out", async () => {
    function Harness() {
      const account = useAccount();
      return <CloudAccountStatus snapshot={account} onUseLocal={vi.fn()} onUseOwnKey={vi.fn()} />;
    }
    const fake = installFakeApi({ account: snapshot(signedIn({ questionsLeft: 1 })) });
    renderWithProviders(<Harness />);
    expect(await screen.findByText("1 of 30 questions left")).toBeVisible();

    act(() =>
      fake.emitAccountChanged(snapshot(signedIn({ status: "trial-used", questionsLeft: 0 }))),
    );

    expect(await screen.findByText(/already used its free trial/)).toBeVisible();
  });
});
