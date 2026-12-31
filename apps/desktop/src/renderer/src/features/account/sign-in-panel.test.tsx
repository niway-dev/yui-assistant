import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AccountSnapshot, AccountState } from "@shared/types";
import { FAKE_VALID_CODE, installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { describe, expect, it, vi } from "vitest";
import { SignInPanel } from "./sign-in-panel";
import { useAccount } from "./use-account";

function snapshot(state: AccountState): AccountSnapshot {
  return { state, canKeepSignIn: true };
}

function renderPanel(state: AccountState) {
  const fake = installFakeApi({ account: snapshot(state) });
  renderWithProviders(<SignInPanel snapshot={snapshot(state)} />);
  return fake;
}

const WAITING: AccountState = { status: "waiting-browser", expiresAt: Date.now() + 125_000 };

describe("SignInPanel", () => {
  it("idle: one way in, the methods, and nothing to paste yet", async () => {
    const user = userEvent.setup();
    const fake = renderPanel({ status: "signed-out", lastFailure: null });

    expect(screen.getByRole("heading", { name: "Sign in on askyui.app" })).toBeVisible();
    expect(screen.getByText("Google, Apple or an email link. No password, no card.")).toBeVisible();
    expect(screen.queryByText("or")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Use a code instead" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Paste a code instead" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Continue in your browser" }));

    expect(fake.accountCalls).toEqual(["startSignIn"]);
  });

  it("waiting for the browser: counts down, reopens the browser, offers a paste or cancel", async () => {
    const user = userEvent.setup();
    // Its own deadline: `WAITING`'s runs from when the file loaded, which a busy machine
    // can put more than a second ago.
    const fake = renderPanel({ status: "waiting-browser", expiresAt: Date.now() + 125_000 });

    expect(screen.getByText("Waiting for your browser…")).toBeVisible();
    expect(
      screen.getByText(
        "Finish on askyui.app. This window picks it up by itself. If it doesn’t, paste the code the page shows.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("timer")).toHaveTextContent("2:05");
    await user.click(screen.getByRole("button", { name: "Open browser again" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(fake.accountCalls).toEqual(["startSignIn", "cancelSignIn"]);
  });

  describe("paste a code instead", () => {
    it("reveals a field and a Sign in button, and sends the code as typed", async () => {
      const user = userEvent.setup();
      const fake = renderPanel(WAITING);

      expect(screen.queryByLabelText("Code from the browser page")).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Paste a code instead" }));

      expect(screen.getByText("Paste the code from the browser page.")).toBeVisible();
      const field = screen.getByLabelText("Code from the browser page");
      const submit = screen.getByRole("button", { name: "Sign in" });
      expect(submit).toBeDisabled();

      await user.type(field, "  eyJhIjoiYiJ9==  ");
      expect(submit).toBeEnabled();
      await user.click(submit);

      expect(fake.accountCalls).toEqual(["useCode:eyJhIjoiYiJ9=="]);
    });

    it("submits with Enter, and ignores an empty or blank field", async () => {
      const user = userEvent.setup();
      const fake = renderPanel(WAITING);
      await user.click(screen.getByRole("button", { name: "Paste a code instead" }));

      await user.type(screen.getByLabelText("Code from the browser page"), "   {Enter}");
      expect(fake.accountCalls).toEqual([]);

      await user.type(screen.getByLabelText("Code from the browser page"), "abc{Enter}");
      expect(fake.accountCalls).toEqual(["useCode:abc"]);
    });

    it("keeps Cancel and Open browser again while the field is open", async () => {
      const user = userEvent.setup();
      const fake = renderPanel(WAITING);
      await user.click(screen.getByRole("button", { name: "Paste a code instead" }));

      expect(screen.queryByRole("button", { name: "Paste a code instead" })).toBeNull();
      await user.click(screen.getByRole("button", { name: "Cancel" }));
      expect(fake.accountCalls).toEqual(["cancelSignIn"]);
    });
  });

  it("offline: says it could not reach askyui.app, saved nothing, and offers a retry", async () => {
    const user = userEvent.setup();
    const fake = renderPanel({ status: "signed-out", lastFailure: "offline" });

    expect(screen.getByText("Couldn’t reach askyui.app")).toBeVisible();
    expect(screen.getByText("Check your connection and retry. Nothing was saved.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(fake.accountCalls).toEqual(["startSignIn"]);
  });

  it("no response: says nothing was saved and offers a retry", async () => {
    const user = userEvent.setup();
    const fake = renderPanel({ status: "signed-out", lastFailure: "no-response" });

    expect(screen.getByText("We didn’t hear back from your browser.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(fake.accountCalls).toEqual(["startSignIn"]);
  });

  it("invalid code: says the code did not work and offers to start again", async () => {
    const user = userEvent.setup();
    const fake = renderPanel({ status: "signed-out", lastFailure: "invalid-code" });

    expect(screen.getByText("That code didn’t work.")).toBeVisible();
    expect(
      screen.getByText(
        "It may have expired or been used already. Start again — each code works once.",
      ),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(fake.accountCalls).toEqual(["startSignIn"]);
  });

  it("not started from this app: says so and offers to start again", async () => {
    const user = userEvent.setup();
    const fake = renderPanel({ status: "signed-out", lastFailure: "not-started-here" });

    expect(screen.getByText("This sign-in wasn’t started from this app.")).toBeVisible();
    expect(screen.getByText("Start again from here, then use the new code.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(fake.accountCalls).toEqual(["startSignIn"]);
  });

  it("unknown failure: says nothing was saved and offers to start again", () => {
    renderPanel({ status: "signed-out", lastFailure: "unknown" });

    expect(screen.getByText("Something went wrong.")).toBeVisible();
    expect(screen.getByText("Nothing was saved. Start again.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
  });

  it("a build with no web address says so, and has nothing to retry", () => {
    renderPanel({ status: "signed-out", lastFailure: "not-configured" });

    expect(screen.getByText("This build doesn’t know where to sign in.")).toBeVisible();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it.each<[string, AccountState]>([
    ["idle", { status: "signed-out", lastFailure: null }],
    ["waiting", WAITING],
    ["invalid code", { status: "signed-out", lastFailure: "invalid-code" }],
    ["offline", { status: "signed-out", lastFailure: "offline" }],
    ["not started here", { status: "signed-out", lastFailure: "not-started-here" }],
    ["not configured", { status: "signed-out", lastFailure: "not-configured" }],
  ])("%s: there is no password field anywhere", async (_name, state) => {
    renderPanel(state);
    const container = document.body;
    if (state.status === "waiting-browser") {
      await userEvent.setup().click(screen.getByRole("button", { name: "Paste a code instead" }));
      // The code field is plain text and carries no password semantics.
      expect(screen.getByLabelText("Code from the browser page")).toHaveAttribute("type", "text");
    }
    expect(container.querySelector('input[type="password"]')).toBeNull();
    expect(container.querySelector('input[autocomplete*="password"]')).toBeNull();
    expect(screen.queryByLabelText(/password/i)).toBeNull();
  });

  it("has no device-code state left", () => {
    renderPanel(WAITING);
    expect(screen.queryByTestId("device-code")).not.toBeInTheDocument();
    expect(screen.queryByText("Enter this code on the web")).not.toBeInTheDocument();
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

    it("goes from idle through the browser wait to a failed paste, then tries again", async () => {
      const user = userEvent.setup();
      const fake = installFakeApi();
      renderWithProviders(<Harness />);

      await user.click(await screen.findByRole("button", { name: "Continue in your browser" }));
      expect(await screen.findByText("Waiting for your browser…")).toBeVisible();
      await user.click(screen.getByRole("button", { name: "Paste a code instead" }));
      await user.type(screen.getByLabelText("Code from the browser page"), "not-the-code{Enter}");

      expect(await screen.findByText("That code didn’t work.")).toBeVisible();
      await user.click(screen.getByRole("button", { name: "Try again" }));
      expect(await screen.findByText("Waiting for your browser…")).toBeVisible();
      expect(fake.accountCalls).toEqual(["startSignIn", "useCode:not-the-code", "startSignIn"]);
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

    it("the valid pasted code ends the panel: the account is signed in", async () => {
      const user = userEvent.setup();
      installFakeApi({ account: snapshot(WAITING) });
      renderWithProviders(<Harness />);

      await user.click(await screen.findByRole("button", { name: "Paste a code instead" }));
      await user.type(
        screen.getByLabelText("Code from the browser page"),
        `${FAKE_VALID_CODE}{Enter}`,
      );

      await waitFor(() =>
        expect(screen.queryByTestId("sign-in-panel")?.textContent ?? "").toBe(""),
      );
    });
  });
});
