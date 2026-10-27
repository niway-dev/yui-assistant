import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AccountSnapshot } from "@shared/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { resetTrialEndDialogForTests, TrialEndDialog } from "./trial-end-dialog";

/**
 * A counted account. Nothing in main produces `trial` / `trial-used` until the gateway
 * counts questions (ADR-0053); the dialog is kept for that day.
 */
function signedIn(status: "trial" | "trial-used" | "untracked"): AccountSnapshot {
  return {
    canKeepSignIn: true,
    state: {
      status: "signed-in",
      user: { email: "user@example.com", name: "Alex Doe" },
      entitlements: {
        plan: { kind: "cloud", status: "trial", trialEndsAt: null },
        cloud:
          status === "untracked"
            ? { status }
            : {
                status,
                questionsLeft: status === "trial" ? 3 : 0,
                questionsIncluded: 30,
                renewsAt: null,
              },
      },
    },
  };
}

const TITLE = "Your 30 free questions are used up";

function mount(callbacks = { onSwitchLocal: vi.fn(), onUseOwnKey: vi.fn() }) {
  renderWithProviders(<TrialEndDialog {...callbacks} />);
  return callbacks;
}

describe("TrialEndDialog", () => {
  beforeEach(() => {
    resetTrialEndDialogForTests();
  });

  it("shows when the signed-in account has used its trial and no call is live", async () => {
    installFakeApi({ account: signedIn("trial-used") });
    mount();
    expect(await screen.findByRole("dialog", { name: TITLE })).toBeInTheDocument();
    expect(
      screen.getByText("Transcription keeps running on this Mac whatever you choose."),
    ).toBeInTheDocument();
  });

  it("stays hidden while the trial still has questions, or signed out", async () => {
    const state = installFakeApi({ account: signedIn("trial") });
    mount();
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    act(() =>
      state.emitAccountChanged({
        canKeepSignIn: true,
        state: { status: "signed-out", lastFailure: null },
      }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("is never shown for the real account, whose trial is not tracked yet", async () => {
    installFakeApi({ account: signedIn("untracked") });
    mount();
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("is never shown during a live call, and appears once the call ends", async () => {
    const state = installFakeApi({
      account: signedIn("trial-used"),
      currentSession: { sessionId: "s1", profileSlug: "p" },
    });
    mount();
    await vi.waitFor(() => expect(state.account.state.status).toBe("signed-in"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    act(() => state.emitSessionChanged(null));
    expect(await screen.findByRole("dialog", { name: TITLE })).toBeInTheDocument();
  });

  it("Decide later dismisses it for the rest of the app session", async () => {
    const state = installFakeApi({ account: signedIn("trial-used") });
    const { unmount } = renderWithProviders(
      <TrialEndDialog onSwitchLocal={vi.fn()} onUseOwnKey={vi.fn()} />,
    );
    await userEvent.setup().click(await screen.findByRole("button", { name: "Decide later" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(state.accountCalls).toEqual([]);

    unmount();
    renderWithProviders(<TrialEndDialog onSwitchLocal={vi.fn()} onUseOwnKey={vi.fn()} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("Keep Cloud opens askyui.app, Switch to Local and Use my own key navigate in the app", async () => {
    const user = userEvent.setup();

    let state = installFakeApi({ account: signedIn("trial-used") });
    mount();
    await user.click(await screen.findByRole("button", { name: /Keep Cloud/ }));
    expect(state.accountCalls).toEqual(["openWeb:upgrade-cloud"]);

    resetTrialEndDialogForTests();
    state = installFakeApi({ account: signedIn("trial-used") });
    const local = mount();
    await user.click(await screen.findByRole("button", { name: /Switch to Local/ }));
    expect(local.onSwitchLocal).toHaveBeenCalledTimes(1);
    expect(state.accountCalls).toEqual([]);

    resetTrialEndDialogForTests();
    installFakeApi({ account: signedIn("trial-used") });
    const key = mount();
    await user.click(await screen.findByRole("button", { name: /Use my own key/ }));
    expect(key.onUseOwnKey).toHaveBeenCalledTimes(1);
  });
});
